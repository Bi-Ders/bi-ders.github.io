-- =====================================================================
--  Bi Ders! — Toplam Çalışma Süresi (study_seconds) Göç Betiği
--  Supabase Dashboard > SQL Editor üzerinde doğrudan çalıştırılabilir
--  (idempotent).
-- =====================================================================

-- 1. public.profiles tablosuna study_seconds sütunu ve >= 0 kısıtı ekle
alter table public.profiles
  add column if not exists study_seconds int not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_study_seconds_nonneg_chk'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_study_seconds_nonneg_chk check (study_seconds >= 0);
  end if;
end $$;

-- 2. Doğrudan UPDATE/INSERT ile study_seconds manipülasyonunu engelle
create or replace function private.protect_profile_role()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_admin() and not private.is_service_context() then
      if new.role <> 'student' then
        new.role := 'student';
      end if;
      new.study_seconds := 0;
    end if;
  else
    if new.role is distinct from old.role
       and not private.is_admin()
       and not private.is_service_context() then
      raise exception 'Rol değiştirme yetkiniz yok.' using errcode = '42501';
    end if;
    if new.study_seconds is distinct from old.study_seconds
       and not private.is_admin()
       and not private.is_service_context() then
      raise exception 'Çalışma süresi doğrudan değiştirilemez.' using errcode = '42501';
    end if;
  end if;
  if new.role in ('teacher', 'admin') then
    new.requested_teacher := false;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_role on public.profiles;
create trigger profiles_protect_role
  before insert or update on public.profiles
  for each row execute function private.protect_profile_role();

-- 3. Yalnızca authenticated kullanıcının kendi süresini (1..120 sn) artırabileceği RPC
create or replace function public.increment_study_seconds(p_seconds int)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_delta int;
  v_total int;
begin
  if v_uid is null then
    raise exception 'Çalışma süresini güncellemek için giriş yapmalısınız.' using errcode = '42501';
  end if;

  if p_seconds is null then
    return coalesce((select study_seconds from public.profiles where id = v_uid), 0);
  end if;

  v_delta := least(greatest(p_seconds, 1), 120);

  update public.profiles
     set study_seconds = study_seconds + v_delta
   where id = v_uid
  returning study_seconds into v_total;

  return coalesce(v_total, 0);
end;
$$;

revoke all on function public.increment_study_seconds(int) from public, anon;
grant execute on function public.increment_study_seconds(int) to authenticated;
