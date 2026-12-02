-- =====================================================================
--  Bi Ders! — Herkese Açık Profil ve Yönetici Ban / Hesap Silme Sistemi
--  Supabase Dashboard > SQL Editor üzerinde doğrudan çalıştırılabilir
--  (idempotent).
-- =====================================================================

-- 1. public.profiles tablosuna ban alanlarını (ve eksikse study_seconds sütununu) ekle
alter table public.profiles add column if not exists study_seconds int not null default 0;
alter table public.profiles add column if not exists is_banned boolean not null default false;
alter table public.profiles add column if not exists banned_until timestamptz;
alter table public.profiles add column if not exists ban_reason text;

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

create index if not exists profiles_is_banned_idx
  on public.profiles (banned_until)
  where is_banned;

-- 2. private.protect_profile_role() tetikleyicisini güncelle:
--    role, study_seconds ve ban alanlarını yalnızca admin veya service_role değiştirebilsin.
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
      if new.is_banned or new.banned_until is not null or new.ban_reason is not null then
        raise exception 'Kısıtlama alanlarını ayarlama yetkiniz yok.' using errcode = '42501';
      end if;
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
    if (
      new.is_banned is distinct from old.is_banned
      or new.banned_until is distinct from old.banned_until
      or new.ban_reason is distinct from old.ban_reason
    )
    and not private.is_admin()
    and not private.is_service_context() then
      raise exception 'Kısıtlama alanlarını değiştirme yetkiniz yok.' using errcode = '42501';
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

-- 3. Herkese açık profil RPC'si (anon ve authenticated için EXECUTE yetkili)
--    email, is_banned, banned_until ve ban_reason SADECE admin veya profil sahibine döner.
create or replace function public.get_public_profile(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_caller_id        uuid    := (select auth.uid());
  v_can_view_private boolean := false;
  v_profile          record;
  v_study_seconds    int     := 0;
  v_quiz_count       int     := 0;
  v_avg_score        int     := 0;
  v_recent_quizzes   jsonb   := '[]'::jsonb;
  v_email            text    := null;
  v_active_ban       boolean := false;
  v_banned_until     timestamptz := null;
  v_ban_reason       text    := null;
begin
  if p_user_id is null then
    return null;
  end if;

  select
    p.id,
    p.full_name,
    p.avatar_url,
    p.role,
    p.study_seconds,
    p.created_at,
    p.is_banned,
    p.banned_until,
    p.ban_reason
  into v_profile
  from public.profiles p
  where p.id = p_user_id;

  if not found then
    return null;
  end if;

  v_can_view_private := v_caller_id is not null and (v_caller_id = p_user_id or private.is_admin());
  v_study_seconds    := greatest(coalesce(v_profile.study_seconds, 0), 0);

  select
    count(*)::int,
    coalesce(
      round(
        avg(
          case
            when qr.total > 0 then (qr.score::numeric * 100.0) / qr.total
            else 0
          end
        )
      )::int,
      0
    )
  into v_quiz_count, v_avg_score
  from public.quiz_results qr
  where qr.user_id = p_user_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',               r.id,
        'quiz_id',          r.quiz_id,
        'quiz_title',       coalesce(r.quiz_title, 'Test'),
        'quiz_slug',        r.quiz_slug,
        'score',            r.score,
        'total',            r.total,
        'percentage',       r.percentage,
        'duration_seconds', r.duration_seconds,
        'created_at',       r.created_at
      )
      order by r.created_at desc
    ),
    '[]'::jsonb
  )
  into v_recent_quizzes
  from (
    select
      qr.id,
      qr.quiz_id,
      q.title as quiz_title,
      q.slug  as quiz_slug,
      qr.score,
      qr.total,
      case
        when qr.total > 0 then round((qr.score::numeric * 100.0) / qr.total)::int
        else 0
      end as percentage,
      qr.duration_seconds,
      qr.created_at
    from public.quiz_results qr
    left join public.quizzes q on q.id = qr.quiz_id
    where qr.user_id = p_user_id
    order by qr.created_at desc
    limit 5
  ) r;

  if v_can_view_private then
    select u.email into v_email from auth.users u where u.id = p_user_id;
    v_active_ban   := v_profile.is_banned and (v_profile.banned_until is null or v_profile.banned_until > now());
    v_banned_until := case when v_active_ban then v_profile.banned_until else null end;
    v_ban_reason   := case when v_active_ban then v_profile.ban_reason else null end;
  end if;

  return jsonb_build_object(
    'id',             v_profile.id,
    'full_name',      v_profile.full_name,
    'avatar_url',     v_profile.avatar_url,
    'role',           v_profile.role,
    'study_seconds',  v_study_seconds,
    'created_at',     v_profile.created_at,
    'quiz_count',     v_quiz_count,
    'avg_score',      v_avg_score,
    'recent_quizzes', v_recent_quizzes,
    'email',          v_email,
    'is_banned',      v_active_ban,
    'banned_until',   v_banned_until,
    'ban_reason',     v_ban_reason
  );
end;
$$;

revoke all on function public.get_public_profile(uuid) from public;
grant execute on function public.get_public_profile(uuid) to anon, authenticated;

-- 4. Yalnızca yöneticilere (private.is_admin()) açık SECURITY DEFINER RPC fonksiyonları

-- 4a. Kullanıcı banlama (süreli veya süresiz)
create or replace function public.admin_ban_user(
  p_user_id uuid,
  p_reason text,
  p_duration_hours int default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_until  timestamptz;
  v_reason text;
begin
  if not private.is_admin() then
    raise exception 'Bu işlem yalnızca yöneticilere açıktır.' using errcode = '42501';
  end if;

  if p_user_id is null then
    raise exception 'Geçersiz kullanıcı kimliği.' using errcode = '22023';
  end if;

  if v_caller is not null and p_user_id = v_caller then
    raise exception 'Yönetici kendi hesabını kısıtlayamaz.' using errcode = '22023';
  end if;

  if p_duration_hours is null or p_duration_hours <= 0 then
    v_until := null;
  else
    v_until := now() + make_interval(hours => p_duration_hours);
  end if;

  v_reason := nullif(left(btrim(coalesce(p_reason, '')), 1000), '');

  update public.profiles
     set is_banned    = true,
         banned_until = v_until,
         ban_reason   = v_reason
   where id = p_user_id;

  if not found then
    raise exception 'Kullanıcı bulunamadı.' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'id',           p_user_id,
    'is_banned',    true,
    'banned_until', v_until,
    'ban_reason',   v_reason
  );
end;
$$;

revoke all on function public.admin_ban_user(uuid, text, int) from public, anon;
grant execute on function public.admin_ban_user(uuid, text, int) to authenticated;

-- 4b. Kullanıcı banını kaldırma
create or replace function public.admin_unban_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Bu işlem yalnızca yöneticilere açıktır.' using errcode = '42501';
  end if;

  if p_user_id is null then
    raise exception 'Geçersiz kullanıcı kimliği.' using errcode = '22023';
  end if;

  update public.profiles
     set is_banned    = false,
         banned_until = null,
         ban_reason   = null
   where id = p_user_id;

  if not found then
    raise exception 'Kullanıcı bulunamadı.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.admin_unban_user(uuid) from public, anon;
grant execute on function public.admin_unban_user(uuid) to authenticated;

-- 4c. Kullanıcı hesabını kalıcı olarak silme (auth.users + bağlı profil)
create or replace function public.admin_delete_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
begin
  if not private.is_admin() then
    raise exception 'Bu işlem yalnızca yöneticilere açıktır.' using errcode = '42501';
  end if;

  if p_user_id is null then
    raise exception 'Geçersiz kullanıcı kimliği.' using errcode = '22023';
  end if;

  if v_caller is not null and p_user_id = v_caller then
    raise exception 'Yönetici kendi hesabını silemez.' using errcode = '22023';
  end if;

  begin
    delete from storage.objects where owner = p_user_id or owner_id = p_user_id::text;
  exception when others then
    null;
  end;

  delete from auth.users where id = p_user_id;
  if not found then
    delete from public.profiles where id = p_user_id;
    if not found then
      raise exception 'Kullanıcı bulunamadı.' using errcode = 'P0002';
    end if;
  end if;
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- 4d. Yönetici paneli kullanıcı listesi (auth.users e-posta bilgisiyle birlikte yalnızca admine döner)
create or replace function public.admin_list_profiles()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Bu işlem yalnızca yöneticilere açıktır.' using errcode = '42501';
  end if;

  return coalesce(
    (
      select jsonb_agg(row_to_json(t)::jsonb order by t.created_at desc)
      from (
        select
          p.id,
          p.full_name,
          p.username,
          p.avatar_url,
          p.bio,
          p.school,
          p.grade,
          p.role,
          p.requested_teacher,
          p.study_seconds,
          p.is_banned,
          p.banned_until,
          p.ban_reason,
          p.created_at,
          u.email
        from public.profiles p
        left join auth.users u on u.id = p.id
        order by p.created_at desc
        limit 500
      ) t
    ),
    '[]'::jsonb
  );
end;
$$;

revoke all on function public.admin_list_profiles() from public, anon;
grant execute on function public.admin_list_profiles() to authenticated;

notify pgrst, 'reload schema';
