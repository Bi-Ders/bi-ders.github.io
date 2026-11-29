-- =====================================================================
--  Bi Ders! — Öğretmen onayı, öğretmen forum moderasyonu (onaylı gizli
--  silme) ve iletişim mesajı silme. İdempotent: tekrar çalıştırılabilir.
--  Supabase SQL Editor'de tek parça olarak çalıştırın.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Silinme talebi sütunları (forum konuları + cevapları)
--    deletion_requested_at IS NOT NULL  => "silinmesi bekleniyor"
-- ---------------------------------------------------------------------
alter table public.forum_topics  add column if not exists deletion_requested_at timestamptz;
alter table public.forum_topics  add column if not exists deletion_requested_by uuid;
alter table public.forum_replies add column if not exists deletion_requested_at timestamptz;
alter table public.forum_replies add column if not exists deletion_requested_by uuid;

create index if not exists forum_topics_pending_deletion_idx
  on public.forum_topics (deletion_requested_at desc) where deletion_requested_at is not null;
create index if not exists forum_replies_pending_deletion_idx
  on public.forum_replies (deletion_requested_at desc) where deletion_requested_at is not null;

-- Öğretmen talepleri listesi için (zaten varsa atlanır)
create index if not exists profiles_requested_teacher_idx
  on public.profiles (created_at desc) where requested_teacher and role = 'student';

-- ---------------------------------------------------------------------
-- 2. Tetikleyici güncellemeleri
-- ---------------------------------------------------------------------

-- 2.1 Konu alan koruması: silinme talebi alanlarını yalnızca admin / RPC değiştirebilir;
--     silinme bekleyen konular admin dışında düzenlenemez.
create or replace function private.protect_forum_topic_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if private.is_service_context() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.last_activity_at := now();
    new.deletion_requested_at := null;
    new.deletion_requested_by := null;
    if not private.is_staff() then
      new.is_pinned := false;
      new.is_locked := false;
      new.is_hidden := false;
      new.reply_count := 0;
      new.view_count := 0;
    end if;
    return new;
  end if;

  if new.created_at is distinct from old.created_at then
    raise exception 'Bu alanları değiştirme yetkiniz yok.' using errcode = '42501';
  end if;

  if private.is_admin() then
    return new;
  end if;

  if old.deletion_requested_at is not null
     or new.deletion_requested_at is distinct from old.deletion_requested_at
     or new.deletion_requested_by is distinct from old.deletion_requested_by then
    raise exception 'Silinme onayı bekleyen içeriği yalnızca yönetici değiştirebilir.' using errcode = '42501';
  end if;

  if private.is_staff() then
    return new;
  end if;

  if new.is_pinned          is distinct from old.is_pinned
     or new.is_locked       is distinct from old.is_locked
     or new.is_hidden       is distinct from old.is_hidden
     or new.reply_count     is distinct from old.reply_count
     or new.view_count      is distinct from old.view_count
     or new.author_id       is distinct from old.author_id
     or new.last_activity_at is distinct from old.last_activity_at
     or new.created_at      is distinct from old.created_at then
    raise exception 'Bu alanları değiştirme yetkiniz yok.' using errcode = '42501';
  end if;

  return new;
end;
$$;

-- 2.2 Cevap alan koruması
create or replace function private.protect_forum_reply_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  topic_owner uuid;
begin
  if private.is_service_context() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.deletion_requested_at := null;
    new.deletion_requested_by := null;
  elsif old.deletion_requested_at is not null
     or new.deletion_requested_at is distinct from old.deletion_requested_at
     or new.deletion_requested_by is distinct from old.deletion_requested_by then
    raise exception 'Silinme onayı bekleyen içeriği yalnızca yönetici değiştirebilir.' using errcode = '42501';
  end if;

  if private.is_staff() then
    return new;
  end if;

  select author_id into topic_owner from public.forum_topics where id = new.topic_id;

  if tg_op = 'INSERT' then
    new.is_hidden := false;
    new.is_accepted := false;
  else
    if new.is_hidden is distinct from old.is_hidden
       or new.author_id is distinct from old.author_id
       or new.topic_id  is distinct from old.topic_id then
      raise exception 'Bu alanları değiştirme yetkiniz yok.' using errcode = '42501';
    end if;
    if new.body is distinct from old.body and old.author_id is distinct from (select auth.uid()) then
      raise exception 'Yalnızca cevabın sahibi metni düzenleyebilir.' using errcode = '42501';
    end if;
    if new.is_accepted is distinct from old.is_accepted and topic_owner is distinct from (select auth.uid()) then
      raise exception 'Yalnızca konu sahibi cevabı kabul edebilir.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- 2.3 Cevap sayacı: silinme bekleyen cevap zaten sayaçtan düşüldüğü için
--     kalıcı silmede ikinci kez düşülmez.
create or replace function private.update_topic_reply_stats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.forum_topics
       set reply_count = reply_count + 1,
           last_activity_at = now()
     where id = new.topic_id;
  elsif tg_op = 'DELETE' and old.deletion_requested_at is null then
    update public.forum_topics
       set reply_count = greatest(reply_count - 1, 0)
     where id = old.topic_id;
  end if;
  return null;
end;
$$;

revoke all on function private.update_topic_reply_stats() from public, anon, authenticated;

-- 2.4 "Çözüldü" eşitlemesi: silinme bekleyen kabul edilmiş cevaplar sayılmaz
create or replace function private.sync_topic_solved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topic_id uuid := coalesce(new.topic_id, old.topic_id);
begin
  update public.forum_topics t
     set is_solved = exists (
           select 1 from public.forum_replies r
            where r.topic_id = t.id and r.is_accepted and r.deletion_requested_at is null
         )
   where t.id = v_topic_id;
  return null;
end;
$$;

revoke all on function private.sync_topic_solved() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. RPC: öğretmen silme talebi + yönetici geri yükleme
-- ---------------------------------------------------------------------

-- 3.1 Öğretmen/yönetici: içeriği gizler ve "silinme bekliyor" olarak işaretler
create or replace function public.request_forum_deletion(p_item_type text, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_topic uuid;
begin
  if v_uid is null or not private.is_staff() then
    raise exception 'Bu işlem için öğretmen yetkisi gerekir.' using errcode = '42501';
  end if;

  if p_item_type = 'topic' then
    update public.forum_topics
       set deletion_requested_at = now(),
           deletion_requested_by = v_uid,
           is_hidden = true
     where id = p_item_id
       and deletion_requested_at is null;
    if not found then
      raise exception 'Konu bulunamadı veya zaten silinme onayı bekliyor.' using errcode = 'P0002';
    end if;

  elsif p_item_type = 'reply' then
    update public.forum_replies
       set deletion_requested_at = now(),
           deletion_requested_by = v_uid,
           is_hidden = true
     where id = p_item_id
       and deletion_requested_at is null
    returning topic_id into v_topic;
    if v_topic is null then
      raise exception 'Yorum bulunamadı veya zaten silinme onayı bekliyor.' using errcode = 'P0002';
    end if;
    update public.forum_topics t
       set reply_count = greatest(t.reply_count - 1, 0),
           is_solved = exists (
             select 1 from public.forum_replies r
              where r.topic_id = t.id and r.is_accepted and r.deletion_requested_at is null
           )
     where t.id = v_topic;

  else
    raise exception 'Geçersiz içerik türü.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.request_forum_deletion(text, uuid) from public, anon;
grant execute on function public.request_forum_deletion(text, uuid) to authenticated;

-- 3.2 Yönetici: silinme talebini iptal eder, içeriği tekrar görünür yapar
create or replace function public.restore_forum_item(p_item_type text, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topic uuid;
begin
  if not private.is_admin() then
    raise exception 'Bu işlem yalnızca yöneticiye açıktır.' using errcode = '42501';
  end if;

  if p_item_type = 'topic' then
    update public.forum_topics
       set deletion_requested_at = null,
           deletion_requested_by = null,
           is_hidden = false
     where id = p_item_id
       and deletion_requested_at is not null;
    if not found then
      raise exception 'Silinme bekleyen konu bulunamadı.' using errcode = 'P0002';
    end if;

  elsif p_item_type = 'reply' then
    update public.forum_replies
       set deletion_requested_at = null,
           deletion_requested_by = null,
           is_hidden = false
     where id = p_item_id
       and deletion_requested_at is not null
    returning topic_id into v_topic;
    if v_topic is null then
      raise exception 'Silinme bekleyen yorum bulunamadı.' using errcode = 'P0002';
    end if;
    update public.forum_topics t
       set reply_count = t.reply_count + 1,
           is_solved = exists (
             select 1 from public.forum_replies r
              where r.topic_id = t.id and r.is_accepted and r.deletion_requested_at is null
           )
     where t.id = v_topic;

  else
    raise exception 'Geçersiz içerik türü.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.restore_forum_item(text, uuid) from public, anon;
grant execute on function public.restore_forum_item(text, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 4. RLS: silinme bekleyen içerik yalnızca yöneticiye görünür;
--    kalıcı silme (öğretmen için) kaldırıldı, yalnızca yönetici / içerik sahibi.
-- ---------------------------------------------------------------------

-- 4.1 FORUM_TOPICS
drop policy if exists "forum_topics_select_visible" on public.forum_topics;
create policy "forum_topics_select_visible" on public.forum_topics
  for select to anon, authenticated
  using (
    (select private.is_admin())
    or (
      deletion_requested_at is null
      and (not is_hidden or author_id = (select auth.uid()) or (select private.is_staff()))
    )
  );

drop policy if exists "forum_topics_update_owner_or_staff" on public.forum_topics;
create policy "forum_topics_update_owner_or_staff" on public.forum_topics
  for update to authenticated
  using (
    (select private.is_admin())
    or (
      deletion_requested_at is null
      and ((author_id = (select auth.uid()) and not is_locked) or (select private.is_staff()))
    )
  )
  with check (
    (select private.is_admin())
    or (
      deletion_requested_at is null
      and (author_id = (select auth.uid()) or (select private.is_staff()))
    )
  );

drop policy if exists "forum_topics_delete_owner_or_staff" on public.forum_topics;
drop policy if exists "forum_topics_delete_owner_or_admin" on public.forum_topics;
create policy "forum_topics_delete_owner_or_admin" on public.forum_topics
  for delete to authenticated
  using (
    (select private.is_admin())
    or (author_id = (select auth.uid()) and deletion_requested_at is null)
  );

-- 4.2 FORUM_REPLIES
drop policy if exists "forum_replies_select_visible" on public.forum_replies;
create policy "forum_replies_select_visible" on public.forum_replies
  for select to anon, authenticated
  using (
    (select private.is_admin())
    or (
      deletion_requested_at is null
      and (not is_hidden or author_id = (select auth.uid()) or (select private.is_staff()))
      and exists (select 1 from public.forum_topics t where t.id = topic_id)  -- konu görünürlüğünü devralır
    )
  );

drop policy if exists "forum_replies_update_owner_topicowner_staff" on public.forum_replies;
create policy "forum_replies_update_owner_topicowner_staff" on public.forum_replies
  for update to authenticated
  using (
    (select private.is_admin())
    or (
      deletion_requested_at is null
      and (
        (select private.is_staff())
        or (
          not is_hidden
          and exists (
            select 1 from public.forum_topics t
             where t.id = topic_id
               and not t.is_hidden
               and not t.is_locked
               and (author_id = (select auth.uid()) or t.author_id = (select auth.uid()))
          )
        )
      )
    )
  )
  with check (
    (select private.is_admin())
    or (
      deletion_requested_at is null
      and (
        (select private.is_staff())
        or (
          not is_hidden
          and exists (
            select 1 from public.forum_topics t
             where t.id = topic_id
               and not t.is_hidden
               and not t.is_locked
               and (author_id = (select auth.uid()) or t.author_id = (select auth.uid()))
          )
        )
      )
    )
  );

drop policy if exists "forum_replies_delete_owner_or_staff" on public.forum_replies;
drop policy if exists "forum_replies_delete_owner_or_admin" on public.forum_replies;
create policy "forum_replies_delete_owner_or_admin" on public.forum_replies
  for delete to authenticated
  using (
    (select private.is_admin())
    or (
      author_id = (select auth.uid())
      and deletion_requested_at is null
      and exists (
        select 1 from public.forum_topics t
         where t.id = topic_id
           and not t.is_hidden
           and not t.is_locked
      )
    )
  );

-- ---------------------------------------------------------------------
-- 5. CONTACT_MESSAGES: yalnızca admin silebilir
-- ---------------------------------------------------------------------
grant delete on table public.contact_messages to authenticated;

drop policy if exists "contact_messages_delete_admin" on public.contact_messages;
create policy "contact_messages_delete_admin" on public.contact_messages
  for delete to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------------
-- 6. PROFILES: öğretmen onayı / reddi için admin güncelleme politikası
--    (mevcut politikayla aynı; güvence için yeniden oluşturulur).
--    Onay: role = 'teacher' (tetikleyici requested_teacher'ı false yapar)
--    Ret : requested_teacher = false, role = 'student' kalır.
-- ---------------------------------------------------------------------
drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));

notify pgrst, 'reload schema';
