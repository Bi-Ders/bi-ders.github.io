-- =====================================================================
--  Bi Ders! — Ban RLS, Bildirimler, Raporlar ve Günlük Seri (Streak)
--  Supabase Dashboard > SQL Editor üzerinde doğrudan çalıştırılabilir
--  (tamamen idempotent).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. GÜNLÜK SERİ (STREAK) SÜTUNLARI — public.profiles
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists study_seconds int not null default 0;
alter table public.profiles add column if not exists is_banned boolean not null default false;
alter table public.profiles add column if not exists banned_until timestamptz;
alter table public.profiles add column if not exists ban_reason text;

alter table public.profiles add column if not exists current_streak int not null default 0;
alter table public.profiles add column if not exists longest_streak int not null default 0;
alter table public.profiles add column if not exists last_streak_date date;
alter table public.profiles add column if not exists daily_study_seconds int not null default 0;
alter table public.profiles add column if not exists daily_study_date date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_current_streak_nonneg_chk'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_current_streak_nonneg_chk check (current_streak >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_longest_streak_nonneg_chk'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_longest_streak_nonneg_chk check (longest_streak >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_daily_study_seconds_nonneg_chk'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_daily_study_seconds_nonneg_chk check (daily_study_seconds >= 0);
  end if;
end $$;


-- ---------------------------------------------------------------------
-- 2. YARDIMCI FONKSİYONLAR: Ban durumu ve Günlük Seri hesaplama
-- ---------------------------------------------------------------------

-- Aktif kısıtlama (ban) kontrolü: admin olmayan ve süresi dolmamış banlı üyeler için true döner
create or replace function private.is_active_banned()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select p.is_banned
         and (p.banned_until is null or p.banned_until > now())
         and p.role <> 'admin'
        from public.profiles p
       where p.id = (select auth.uid())
    ),
    false
  );
$$;

revoke all on function private.is_active_banned() from public;
grant execute on function private.is_active_banned() to authenticated, anon;

-- Kullanıcının bugün veya dün aktif serisi varsa mevcut seriyi, aksi halde 0 döner
create or replace function private.effective_streak(
  p_current_streak int,
  p_last_streak_date date
)
returns int
language sql
stable
set search_path = ''
as $$
  select case
    when p_last_streak_date is null then 0
    when p_last_streak_date >= ((now() at time zone 'Europe/Istanbul')::date - 1)
      then greatest(coalesce(p_current_streak, 0), 0)
    else 0
  end;
$$;

revoke all on function private.effective_streak(int, date) from public;
grant execute on function private.effective_streak(int, date) to authenticated, anon;

-- Günlük seri aktivite kaydı (en az 300 sn çalışma veya en az 1 test çözülünce çağrılır)
create or replace function private.record_daily_streak_activity(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today     date := (now() at time zone 'Europe/Istanbul')::date;
  v_cur       int;
  v_long      int;
  v_last      date;
  v_next_cur  int;
  v_next_long int;
begin
  if p_user_id is null then
    return;
  end if;

  select p.current_streak, p.longest_streak, p.last_streak_date
    into v_cur, v_long, v_last
    from public.profiles p
   where p.id = p_user_id
     for update;

  if not found then
    return;
  end if;

  if v_last = v_today then
    v_next_cur := greatest(coalesce(v_cur, 0), 1);
  elsif v_last = (v_today - 1) then
    v_next_cur := greatest(coalesce(v_cur, 0), 0) + 1;
  elsif v_last is not null and v_last > v_today then
    v_next_cur := greatest(coalesce(v_cur, 0), 1);
  else
    v_next_cur := 1;
  end if;

  v_next_long := greatest(coalesce(v_long, 0), v_next_cur);

  if v_last is distinct from v_today
     or v_cur is distinct from v_next_cur
     or v_long is distinct from v_next_long then
    update public.profiles
       set current_streak  = v_next_cur,
           longest_streak  = v_next_long,
           last_streak_date = greatest(coalesce(v_last, v_today), v_today)
     where id = p_user_id;
  end if;
end;
$$;

revoke all on function private.record_daily_streak_activity(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. PROFİL ALAN KORUMASI: protect_profile_role güncellemesi
-- ---------------------------------------------------------------------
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
      new.current_streak := 0;
      new.longest_streak := 0;
      new.last_streak_date := null;
      new.daily_study_seconds := 0;
      new.daily_study_date := null;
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
    if (
      new.study_seconds is distinct from old.study_seconds
      or new.current_streak is distinct from old.current_streak
      or new.longest_streak is distinct from old.longest_streak
      or new.last_streak_date is distinct from old.last_streak_date
      or new.daily_study_seconds is distinct from old.daily_study_seconds
      or new.daily_study_date is distinct from old.daily_study_date
    )
    and not private.is_admin()
    and not private.is_service_context() then
      raise exception 'Çalışma süresi ve seri alanları doğrudan değiştirilemez.' using errcode = '42501';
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


-- ---------------------------------------------------------------------
-- 4. BİLDİRİMLER TABLOSU, RLS VE TETİKLEYİCİLER (public.notifications)
-- ---------------------------------------------------------------------
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null constraint notifications_user_id_fkey references public.profiles (id) on delete cascade,
  actor_id   uuid constraint notifications_actor_id_fkey references public.profiles (id) on delete set null,
  type       text not null constraint notifications_type_chk check (type in ('forum_reply', 'comment_like', 'system')),
  title      text not null constraint notifications_title_len_chk check (char_length(btrim(title)) between 1 and 200),
  body       text constraint notifications_body_len_chk check (body is null or char_length(body) <= 500),
  link       text constraint notifications_link_safe_chk check (
               link is null
               or (
                 char_length(link) between 1 and 500
                 and link ~ '^/[a-zA-Z0-9._/#?=&-]+$'
                 and link not like '//%'
                 and link not like '%..%'
               )
             ),
  is_read    boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

create index if not exists notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where not is_read;

create index if not exists notifications_actor_idx
  on public.notifications (actor_id);

alter table public.notifications enable row level security;

revoke all on table public.notifications from public, anon, authenticated;
grant select, update, delete on table public.notifications to authenticated;

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "notifications_delete_own" on public.notifications;
create policy "notifications_delete_own" on public.notifications
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- İstemci üzerinden yalnızca is_read sütununun güncellenebilmesini zorunlu kıl
create or replace function private.protect_notification_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if private.is_service_context() then
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.actor_id is distinct from old.actor_id
     or new.type is distinct from old.type
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.link is distinct from old.link
     or new.created_at is distinct from old.created_at then
    raise exception 'Bildirim içeriği değiştirilemez.' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists notifications_protect_fields on public.notifications;
create trigger notifications_protect_fields
  before update on public.notifications
  for each row execute function private.protect_notification_fields();

-- Forum konusuna yeni cevap geldiğinde konu sahibine bildirim gönder (kendi kendine değilse)
create or replace function private.notify_on_forum_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topic_owner uuid;
  v_topic_title text;
  v_is_hidden   boolean;
  v_actor_name  text;
begin
  select t.author_id, t.title, (t.is_hidden or t.deletion_requested_at is not null)
    into v_topic_owner, v_topic_title, v_is_hidden
    from public.forum_topics t
   where t.id = new.topic_id;

  if v_topic_owner is null or v_is_hidden or v_topic_owner = new.author_id then
    return null;
  end if;

  select coalesce(nullif(btrim(p.full_name), ''), 'Bir üye')
    into v_actor_name
    from public.profiles p
   where p.id = new.author_id;

  insert into public.notifications (user_id, actor_id, type, title, body, link)
  values (
    v_topic_owner,
    new.author_id,
    'forum_reply',
    left(coalesce(v_actor_name, 'Bir üye') || ' konuna yanıt yazdı', 200),
    left(btrim(coalesce(v_topic_title, 'Forum') || ' — ' || coalesce(new.body, '')), 300),
    '/forum/' || new.topic_id::text || '#yorum-' || new.id::text
  );

  return null;
end;
$$;

revoke all on function private.notify_on_forum_reply() from public, anon, authenticated;

drop trigger if exists forum_replies_notify on public.forum_replies;
create trigger forum_replies_notify
  after insert on public.forum_replies
  for each row execute function private.notify_on_forum_reply();

-- Forum yorumu veya konusu beğenildiğinde sahibine hafif bildirim gönder (kendi kendine değilse)
create or replace function private.notify_on_forum_like()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id   uuid;
  v_topic_id   uuid;
  v_excerpt    text;
  v_actor_name text;
  v_title      text;
  v_link       text;
begin
  if new.target_type = 'reply' then
    select r.author_id, r.topic_id, r.body
      into v_owner_id, v_topic_id, v_excerpt
      from public.forum_replies r
     where r.id = new.target_id
       and not r.is_hidden
       and r.deletion_requested_at is null;

    if v_owner_id is null or v_topic_id is null or v_owner_id = new.user_id then
      return null;
    end if;

    v_link := '/forum/' || v_topic_id::text || '#yorum-' || new.target_id::text;
  elsif new.target_type = 'topic' then
    select t.author_id, t.id, t.title
      into v_owner_id, v_topic_id, v_excerpt
      from public.forum_topics t
     where t.id = new.target_id
       and not t.is_hidden
       and t.deletion_requested_at is null;

    if v_owner_id is null or v_topic_id is null or v_owner_id = new.user_id then
      return null;
    end if;

    v_link := '/forum/' || v_topic_id::text;
  else
    return null;
  end if;

  -- Aynı kullanıcının aynı içeriği art arda beğenip geri alması durumunda bildirim spam'ini önle
  if exists (
    select 1
      from public.notifications n
     where n.user_id = v_owner_id
       and n.actor_id = new.user_id
       and n.type = 'comment_like'
       and n.link = v_link
       and n.created_at > now() - interval '1 hour'
  ) then
    return null;
  end if;

  select coalesce(nullif(btrim(p.full_name), ''), 'Bir üye')
    into v_actor_name
    from public.profiles p
   where p.id = new.user_id;

  v_title := case
    when new.target_type = 'reply' then left(coalesce(v_actor_name, 'Bir üye') || ' yorumunu beğendi', 200)
    else left(coalesce(v_actor_name, 'Bir üye') || ' gönderini beğendi', 200)
  end;

  insert into public.notifications (user_id, actor_id, type, title, body, link)
  values (
    v_owner_id,
    new.user_id,
    'comment_like',
    v_title,
    left(btrim(coalesce(v_excerpt, '')), 240),
    v_link
  );

  return null;
end;
$$;

revoke all on function private.notify_on_forum_like() from public, anon, authenticated;

drop trigger if exists forum_likes_notify on public.forum_likes;
create trigger forum_likes_notify
  after insert on public.forum_likes
  for each row execute function private.notify_on_forum_like();


-- ---------------------------------------------------------------------
-- 5. RAPORLAR TABLOSU VE RLS (public.reports)
--    Eski şemadan kalma sütunlar (item_type, item_id, resolved_by, updated_at)
--    varsa veri kaybı olmadan yeni yapıya idempotent olarak dönüştürülür.
-- ---------------------------------------------------------------------
create table if not exists public.reports (
  id             uuid primary key default gen_random_uuid(),
  reporter_id    uuid not null constraint reports_reporter_id_fkey references public.profiles (id) on delete cascade,
  target_type    text not null constraint reports_target_type_chk check (target_type in ('forum_post', 'forum_comment')),
  target_id      uuid not null,
  target_user_id uuid constraint reports_target_user_id_fkey references public.profiles (id) on delete set null,
  reason         text not null constraint reports_reason_len_chk check (char_length(btrim(reason)) between 3 and 1000),
  status         text not null default 'open' constraint reports_status_chk check (status in ('open', 'resolved', 'dismissed')),
  created_at     timestamptz not null default now()
);

drop trigger if exists reports_updated_at on public.reports;
drop index if exists public.reports_resolved_by_idx;

do $$
declare
  c record;
begin
  alter table public.reports add column if not exists target_type text;
  alter table public.reports add column if not exists target_id uuid;
  alter table public.reports add column if not exists target_user_id uuid references public.profiles (id) on delete set null;

  -- Eski şemadan geçiş (item_type / item_id sütunları mevcutsa)
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'reports' and column_name = 'item_type'
  ) then
    execute $sql$
      update public.reports
         set target_type = case item_type
                             when 'forum_topic' then 'forum_post'
                             when 'forum_reply' then 'forum_comment'
                             else null
                           end
       where target_type is null
    $sql$;
    delete from public.reports where target_type is null;
    alter table public.reports drop column if exists item_type;
  end if;

  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'reports' and column_name = 'item_id'
  ) then
    execute 'update public.reports set target_id = item_id where target_id is null';
    delete from public.reports where target_id is null;
    alter table public.reports drop column if exists item_id;
  end if;

  alter table public.reports drop column if exists resolved_by;
  alter table public.reports drop column if exists updated_at;

  -- status sütunu eski enum tipindeyse text tipine çevir
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'reports'
       and column_name = 'status'
       and data_type <> 'text'
  ) then
    drop policy if exists "reports_insert_auth" on public.reports;
    alter table public.reports alter column status drop default;
    alter table public.reports
      alter column status type text
      using (
        case
          when status::text in ('open', 'resolved', 'dismissed') then status::text
          else 'open'
        end
      );
    alter table public.reports alter column status set default 'open';
  end if;

  -- Eski adsız check kısıtlarını temizle ve isimlendirilmiş kısıtları yeniden kur
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.reports'::regclass
       and contype = 'c'
       and conname not in ('reports_target_type_chk', 'reports_reason_len_chk', 'reports_status_chk')
  loop
    execute format('alter table public.reports drop constraint if exists %I', c.conname);
  end loop;

  alter table public.reports alter column target_type set not null;
  alter table public.reports alter column target_id set not null;
  alter table public.reports alter column status set default 'open';
  alter table public.reports alter column status set not null;

  if not exists (
    select 1 from pg_constraint
     where conname = 'reports_target_type_chk' and conrelid = 'public.reports'::regclass
  ) then
    alter table public.reports
      add constraint reports_target_type_chk check (target_type in ('forum_post', 'forum_comment'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'reports_reason_len_chk' and conrelid = 'public.reports'::regclass
  ) then
    alter table public.reports
      add constraint reports_reason_len_chk check (char_length(btrim(reason)) between 3 and 1000);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'reports_status_chk' and conrelid = 'public.reports'::regclass
  ) then
    alter table public.reports
      add constraint reports_status_chk check (status in ('open', 'resolved', 'dismissed'));
  end if;
end $$;

create index if not exists reports_status_idx      on public.reports (status, created_at desc);
create index if not exists reports_reporter_idx    on public.reports (reporter_id);
create index if not exists reports_target_idx      on public.reports (target_type, target_id);
create index if not exists reports_target_user_idx on public.reports (target_user_id);

-- Rapor eklenirken hedef içeriğin gerçek yazarını doğrula ve hız sınırı uygula
create or replace function private.prepare_report_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid         uuid := coalesce(new.reporter_id, (select auth.uid()));
  v_real_author uuid;
  v_recent_cnt  int := 0;
begin
  if not private.is_service_context() then
    new.created_at := now();
    new.status := 'open';
    new.reason := left(btrim(coalesce(new.reason, '')), 1000);

    if v_uid is not null then
      select count(*)
        into v_recent_cnt
        from public.reports r
       where r.reporter_id = v_uid
         and r.created_at > now() - interval '1 minute';

      if v_recent_cnt >= 5 then
        raise exception 'Çok sık rapor gönderiyorsunuz. Lütfen bir dakika bekleyip tekrar deneyin.'
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  if new.target_type = 'forum_post' then
    select t.author_id into v_real_author from public.forum_topics t where t.id = new.target_id;
    if not found then
      raise exception 'Şikayet edilen forum gönderisi bulunamadı.' using errcode = 'P0002';
    end if;
  elsif new.target_type = 'forum_comment' then
    select r.author_id into v_real_author from public.forum_replies r where r.id = new.target_id;
    if not found then
      raise exception 'Şikayet edilen yorum bulunamadı.' using errcode = 'P0002';
    end if;
  end if;

  new.target_user_id := coalesce(v_real_author, new.target_user_id);
  return new;
end;
$$;

revoke all on function private.prepare_report_insert() from public, anon, authenticated;

drop trigger if exists reports_prepare_insert on public.reports;
create trigger reports_prepare_insert
  before insert on public.reports
  for each row execute function private.prepare_report_insert();

alter table public.reports enable row level security;

revoke all on table public.reports from public, anon, authenticated;
grant select, insert, update, delete on table public.reports to authenticated;

drop policy if exists "reports_select_own_or_staff" on public.reports;
drop policy if exists "reports_update_staff" on public.reports;
drop policy if exists "reports_insert_auth" on public.reports;
drop policy if exists "reports_select_admin" on public.reports;
drop policy if exists "reports_update_admin" on public.reports;
drop policy if exists "reports_delete_admin" on public.reports;

create policy "reports_insert_auth" on public.reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and status = 'open'
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  );

create policy "reports_select_admin" on public.reports
  for select to authenticated
  using ((select private.is_admin()));

create policy "reports_update_admin" on public.reports
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "reports_delete_admin" on public.reports
  for delete to authenticated
  using ((select private.is_admin()));


-- ---------------------------------------------------------------------
-- 6. RPC VE TETİKLEYİCİ GÜNCELLEMELERİ:
--    increment_study_seconds, quiz_results streak, get_public_profile,
--    admin_list_profiles, toggle_forum_like ve request_forum_deletion
-- ---------------------------------------------------------------------

-- Test sonucu eklendiğinde (en az 1 test çözülünce) günlük seriyi otomatik güncelle
create or replace function private.handle_quiz_result_streak()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.record_daily_streak_activity(new.user_id);
  return null;
end;
$$;

revoke all on function private.handle_quiz_result_streak() from public, anon, authenticated;

drop trigger if exists quiz_results_streak on public.quiz_results;
create trigger quiz_results_streak
  after insert on public.quiz_results
  for each row execute function private.handle_quiz_result_streak();

-- submit_quiz: sonuç kaydından sonra güncel seri bilgisini de döner
create or replace function public.submit_quiz(
  p_quiz_id uuid,
  p_answers jsonb,
  p_duration_seconds int default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user          uuid  := (select auth.uid());
  v_score         int   := 0;
  v_total         int   := 0;
  v_recent_count  int   := 0;
  v_clean_answers jsonb := '{}'::jsonb;
  v_details       jsonb := '[]'::jsonb;
  v_duration      int;
  v_result        uuid;
  q               record;
  v_raw_val       jsonb;
  v_raw_text      text;
  v_choice        int;
  v_cur_streak    int   := 0;
  v_long_streak   int   := 0;
  v_last_streak   date  := null;
begin
  if v_user is null then
    raise exception 'Test göndermek için giriş yapmalısınız.' using errcode = '42501';
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Geçersiz cevap biçimi.' using errcode = '22023';
  end if;

  if octet_length(p_answers::text) > 8192 or pg_column_size(p_answers) > 8192 then
    raise exception 'Cevap verisi izin verilen boyut sınırını (8192 bayt) aşıyor.' using errcode = '22023';
  end if;

  select count(*)
    into v_recent_count
    from public.quiz_results
   where user_id = v_user
     and created_at > now() - interval '1 minute';

  if v_recent_count >= 5 then
    raise exception 'Çok sık test gönderimi yapıyorsunuz. Lütfen bir dakika bekleyip tekrar deneyin.'
      using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.quizzes where id = p_quiz_id and is_published) then
    raise exception 'Test bulunamadı.' using errcode = 'P0002';
  end if;

  v_duration := case
                  when p_duration_seconds is not null and p_duration_seconds >= 0
                  then least(p_duration_seconds, 86400)
                  else null
                end;

  for q in
    select qq.id, qq.options, k.correct_option, k.explanation
      from public.quiz_questions qq
      join public.quiz_answer_keys k on k.question_id = qq.id
     where qq.quiz_id = p_quiz_id
     order by qq.sort_order, qq.created_at
  loop
    v_total := v_total + 1;
    v_choice := null;

    if p_answers ? q.id::text then
      v_raw_val := p_answers -> q.id::text;
      if jsonb_typeof(v_raw_val) = 'number' then
        v_raw_text := p_answers ->> q.id::text;
        if v_raw_text ~ '^[0-9]{1,2}$' then
          v_choice := v_raw_text::int;
          if v_choice < 0 or v_choice >= jsonb_array_length(q.options) then
            v_choice := null;
          end if;
        end if;
      end if;
    end if;

    if v_choice is not null then
      v_clean_answers := v_clean_answers || jsonb_build_object(q.id::text, v_choice);
    end if;

    if v_choice is not null and v_choice = q.correct_option then
      v_score := v_score + 1;
    end if;

    v_details := v_details || jsonb_build_object(
      'question_id',    q.id,
      'selected',       v_choice,
      'correct_option', q.correct_option,
      'is_correct',     v_choice is not null and v_choice = q.correct_option,
      'explanation',    q.explanation
    );
  end loop;

  insert into public.quiz_results (quiz_id, user_id, score, total, answers, duration_seconds)
  values (p_quiz_id, v_user, v_score, v_total, v_clean_answers, v_duration)
  returning id into v_result;

  -- Güvence: tetikleyiciye ek olarak seri kaydını doğrula ve güncel değerleri oku
  perform private.record_daily_streak_activity(v_user);

  select
    private.effective_streak(p.current_streak, p.last_streak_date),
    greatest(coalesce(p.longest_streak, 0), 0),
    p.last_streak_date
  into v_cur_streak, v_long_streak, v_last_streak
  from public.profiles p
  where p.id = v_user;

  return jsonb_build_object(
    'result_id',        v_result,
    'score',            v_score,
    'total',            v_total,
    'details',          v_details,
    'current_streak',   coalesce(v_cur_streak, 0),
    'longest_streak',   coalesce(v_long_streak, 0),
    'last_streak_date', v_last_streak
  );
end;
$$;

revoke all on function public.submit_quiz(uuid, jsonb, int) from public, anon;
grant execute on function public.submit_quiz(uuid, jsonb, int) to authenticated;

-- increment_study_seconds: günlük çalışma süresini takip eder ve >= 300 sn olunca seriyi günceller
drop function if exists public.increment_study_seconds(int);

create or replace function public.increment_study_seconds(p_seconds int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_today      date := (now() at time zone 'Europe/Istanbul')::date;
  v_delta      int;
  v_total      int  := 0;
  v_daily      int  := 0;
  v_daily_date date := null;
  v_cur        int  := 0;
  v_long       int  := 0;
  v_last       date := null;
begin
  if v_uid is null then
    raise exception 'Çalışma süresini güncellemek için giriş yapmalısınız.' using errcode = '42501';
  end if;

  if p_seconds is not null then
    v_delta := least(greatest(p_seconds, 1), 120);

    update public.profiles p
       set study_seconds = p.study_seconds + v_delta,
           daily_study_seconds = case
             when p.daily_study_date = v_today then p.daily_study_seconds + v_delta
             else v_delta
           end,
           daily_study_date = v_today
     where p.id = v_uid
    returning p.study_seconds, p.daily_study_seconds, p.daily_study_date
         into v_total, v_daily, v_daily_date;

    if coalesce(v_daily, 0) >= 300 then
      perform private.record_daily_streak_activity(v_uid);
    end if;
  end if;

  select
    coalesce(p.study_seconds, 0),
    case when p.daily_study_date = v_today then coalesce(p.daily_study_seconds, 0) else 0 end,
    p.daily_study_date,
    private.effective_streak(p.current_streak, p.last_streak_date),
    greatest(coalesce(p.longest_streak, 0), 0),
    p.last_streak_date
  into v_total, v_daily, v_daily_date, v_cur, v_long, v_last
  from public.profiles p
  where p.id = v_uid;

  return jsonb_build_object(
    'study_seconds',       coalesce(v_total, 0),
    'daily_study_seconds', coalesce(v_daily, 0),
    'daily_study_date',    v_daily_date,
    'current_streak',      coalesce(v_cur, 0),
    'longest_streak',      coalesce(v_long, 0),
    'last_streak_date',    v_last
  );
end;
$$;

revoke all on function public.increment_study_seconds(int) from public, anon;
grant execute on function public.increment_study_seconds(int) to authenticated;

-- get_public_profile: current_streak ve longest_streak alanlarını da döner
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
  v_current_streak   int     := 0;
  v_longest_streak   int     := 0;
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
    p.current_streak,
    p.longest_streak,
    p.last_streak_date,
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
  v_current_streak   := private.effective_streak(v_profile.current_streak, v_profile.last_streak_date);
  v_longest_streak   := greatest(coalesce(v_profile.longest_streak, 0), v_current_streak);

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
    'current_streak', v_current_streak,
    'longest_streak', v_longest_streak,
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

-- admin_list_profiles: seri alanlarını da içerecek şekilde güncelle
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
          private.effective_streak(p.current_streak, p.last_streak_date) as current_streak,
          greatest(coalesce(p.longest_streak, 0), 0) as longest_streak,
          p.last_streak_date,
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

-- toggle_forum_like & request_forum_deletion: banlı kullanıcıları RPC katmanında da engelle
create or replace function public.toggle_forum_like(p_target_type text, p_target_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_liked boolean;
  v_count int;
begin
  if v_uid is null then
    raise exception 'Beğenmek için giriş yapmalısınız.' using errcode = '42501';
  end if;

  if not private.is_admin() and private.is_active_banned() then
    raise exception 'Hesabınız kısıtlandığı için beğeni işlemi yapamazsınız.' using errcode = '42501';
  end if;

  if p_target_id is null or p_target_type not in ('topic', 'reply') then
    raise exception 'Geçersiz beğeni hedefi.' using errcode = '22023';
  end if;

  if p_target_type = 'topic' then
    perform 1
       from public.forum_topics t
      where t.id = p_target_id
        and (
          private.is_admin()
          or (
            t.deletion_requested_at is null
            and (not t.is_hidden or t.author_id = v_uid or private.is_staff())
          )
        )
        for update;
    if not found then
      raise exception 'Konu bulunamadı.' using errcode = 'P0002';
    end if;
  else
    perform 1
       from public.forum_replies r
       join public.forum_topics t on t.id = r.topic_id
      where r.id = p_target_id
        and (
          private.is_admin()
          or (
            r.deletion_requested_at is null
            and t.deletion_requested_at is null
            and (not r.is_hidden or r.author_id = v_uid or private.is_staff())
            and (not t.is_hidden or t.author_id = v_uid or private.is_staff())
          )
        )
        for update of r;
    if not found then
      raise exception 'Yorum bulunamadı.' using errcode = 'P0002';
    end if;
  end if;

  delete from public.forum_likes
   where user_id = v_uid
     and target_type = p_target_type
     and target_id = p_target_id;

  if found then
    v_liked := false;
  else
    insert into public.forum_likes (user_id, target_type, target_id)
    values (v_uid, p_target_type, p_target_id)
    on conflict (user_id, target_type, target_id) do nothing;
    v_liked := true;
  end if;

  if p_target_type = 'topic' then
    select like_count into v_count from public.forum_topics where id = p_target_id;
  else
    select like_count into v_count from public.forum_replies where id = p_target_id;
  end if;

  return jsonb_build_object(
    'liked',      v_liked,
    'like_count', coalesce(v_count, 0)
  );
end;
$$;

revoke all on function public.toggle_forum_like(text, uuid) from public, anon;
grant execute on function public.toggle_forum_like(text, uuid) to authenticated;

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

  if not private.is_admin() and private.is_active_banned() then
    raise exception 'Hesabınız kısıtlandığı için bu işlemi gerçekleştiremezsiniz.' using errcode = '42501';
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


-- ---------------------------------------------------------------------
-- 7. BAN RLS POLİTİKALARI: Kullanıcıların yazabildiği tüm tablolarda
--    INSERT / UPDATE / DELETE politikalarına `and not private.is_active_banned()`
--    eklenir (adminler hariç).
-- ---------------------------------------------------------------------

-- 7.1 PROFILES
drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles
  for insert to authenticated
  with check (
    id = (select auth.uid())
    and role = 'student'
    and not (select private.is_active_banned())
  );

drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin" on public.profiles
  for update to authenticated
  using (
    (select private.is_admin())
    or (id = (select auth.uid()) and not (select private.is_active_banned()))
  )
  with check (
    (select private.is_admin())
    or (id = (select auth.uid()) and not (select private.is_active_banned()))
  );

-- 7.2 CONTENTS
drop policy if exists "contents_insert_staff" on public.contents;
create policy "contents_insert_staff" on public.contents
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and (
      (select private.is_admin())
      or ((select private.is_staff()) and not (select private.is_active_banned()))
    )
  );

drop policy if exists "contents_update_owner_or_admin" on public.contents;
create policy "contents_update_owner_or_admin" on public.contents
  for update to authenticated
  using (
    (select private.is_admin())
    or (author_id = (select auth.uid()) and (select private.is_staff()) and not (select private.is_active_banned()))
  )
  with check (
    (select private.is_admin())
    or (author_id = (select auth.uid()) and (select private.is_staff()) and not (select private.is_active_banned()))
  );

drop policy if exists "contents_delete_owner_or_admin" on public.contents;
create policy "contents_delete_owner_or_admin" on public.contents
  for delete to authenticated
  using (
    (select private.is_admin())
    or (author_id = (select auth.uid()) and (select private.is_staff()) and not (select private.is_active_banned()))
  );

-- 7.3 FORUM_TOPICS
drop policy if exists "forum_topics_insert_auth" on public.forum_topics;
create policy "forum_topics_insert_auth" on public.forum_topics
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  );

drop policy if exists "forum_topics_update_owner_or_staff" on public.forum_topics;
create policy "forum_topics_update_owner_or_staff" on public.forum_topics
  for update to authenticated
  using (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and deletion_requested_at is null
      and ((author_id = (select auth.uid()) and not is_locked) or (select private.is_staff()))
    )
  )
  with check (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and deletion_requested_at is null
      and (author_id = (select auth.uid()) or (select private.is_staff()))
    )
  );

drop policy if exists "forum_topics_delete_owner_or_admin" on public.forum_topics;
create policy "forum_topics_delete_owner_or_admin" on public.forum_topics
  for delete to authenticated
  using (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and author_id = (select auth.uid())
      and deletion_requested_at is null
    )
  );

-- 7.4 FORUM_REPLIES
drop policy if exists "forum_replies_insert_auth" on public.forum_replies;
create policy "forum_replies_insert_auth" on public.forum_replies
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and ((select private.is_admin()) or not (select private.is_active_banned()))
    and exists (
      select 1 from public.forum_topics t
       where t.id = topic_id
         and not t.is_hidden
         and (not t.is_locked or (select private.is_staff()))
    )
  );

drop policy if exists "forum_replies_update_owner_topicowner_staff" on public.forum_replies;
create policy "forum_replies_update_owner_topicowner_staff" on public.forum_replies
  for update to authenticated
  using (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and deletion_requested_at is null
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
      not (select private.is_active_banned())
      and deletion_requested_at is null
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

drop policy if exists "forum_replies_delete_owner_or_admin" on public.forum_replies;
create policy "forum_replies_delete_owner_or_admin" on public.forum_replies
  for delete to authenticated
  using (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and author_id = (select auth.uid())
      and deletion_requested_at is null
      and exists (
        select 1 from public.forum_topics t
         where t.id = topic_id
           and not t.is_hidden
           and not t.is_locked
      )
    )
  );

-- 7.5 FORUM_LIKES (savunma derinliği RLS politikaları; doğrudan tablo yazımı toggle_forum_like RPC ile sınırlandırılır)
drop policy if exists "forum_likes_insert_own" on public.forum_likes;
create policy "forum_likes_insert_own" on public.forum_likes
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  );

drop policy if exists "forum_likes_update_own" on public.forum_likes;
create policy "forum_likes_update_own" on public.forum_likes
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  )
  with check (
    user_id = (select auth.uid())
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  );

drop policy if exists "forum_likes_delete_own" on public.forum_likes;
create policy "forum_likes_delete_own" on public.forum_likes
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  );

-- 7.6 QUIZZES, QUIZ_QUESTIONS, QUIZ_ANSWER_KEYS, QUIZ_RESULTS
drop policy if exists "quizzes_insert_staff" on public.quizzes;
create policy "quizzes_insert_staff" on public.quizzes
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and (
      (select private.is_admin())
      or ((select private.is_staff()) and not (select private.is_active_banned()))
    )
  );

drop policy if exists "quizzes_update_owner_or_admin" on public.quizzes;
create policy "quizzes_update_owner_or_admin" on public.quizzes
  for update to authenticated
  using (
    (select private.is_admin())
    or (author_id = (select auth.uid()) and (select private.is_staff()) and not (select private.is_active_banned()))
  )
  with check (
    (select private.is_admin())
    or (author_id = (select auth.uid()) and (select private.is_staff()) and not (select private.is_active_banned()))
  );

drop policy if exists "quizzes_delete_owner_or_admin" on public.quizzes;
create policy "quizzes_delete_owner_or_admin" on public.quizzes
  for delete to authenticated
  using (
    (select private.is_admin())
    or (author_id = (select auth.uid()) and (select private.is_staff()) and not (select private.is_active_banned()))
  );

drop policy if exists "quiz_questions_insert_owner_or_admin" on public.quiz_questions;
create policy "quiz_questions_insert_owner_or_admin" on public.quiz_questions
  for insert to authenticated
  with check (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and exists (select 1 from public.quizzes q where q.id = quiz_id and q.author_id = (select auth.uid()) and (select private.is_staff()))
    )
  );

drop policy if exists "quiz_questions_update_owner_or_admin" on public.quiz_questions;
create policy "quiz_questions_update_owner_or_admin" on public.quiz_questions
  for update to authenticated
  using (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and exists (select 1 from public.quizzes q where q.id = quiz_id and q.author_id = (select auth.uid()) and (select private.is_staff()))
    )
  )
  with check (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and exists (select 1 from public.quizzes q where q.id = quiz_id and q.author_id = (select auth.uid()) and (select private.is_staff()))
    )
  );

drop policy if exists "quiz_questions_delete_owner_or_admin" on public.quiz_questions;
create policy "quiz_questions_delete_owner_or_admin" on public.quiz_questions
  for delete to authenticated
  using (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and exists (select 1 from public.quizzes q where q.id = quiz_id and q.author_id = (select auth.uid()) and (select private.is_staff()))
    )
  );

drop policy if exists "quiz_answer_keys_owner_or_admin" on public.quiz_answer_keys;
drop policy if exists "quiz_answer_keys_select_owner_or_admin" on public.quiz_answer_keys;
drop policy if exists "quiz_answer_keys_insert_owner_or_admin" on public.quiz_answer_keys;
drop policy if exists "quiz_answer_keys_update_owner_or_admin" on public.quiz_answer_keys;
drop policy if exists "quiz_answer_keys_delete_owner_or_admin" on public.quiz_answer_keys;

create policy "quiz_answer_keys_select_owner_or_admin" on public.quiz_answer_keys
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (
      select 1 from public.quiz_questions qq
        join public.quizzes q on q.id = qq.quiz_id
       where qq.id = question_id and q.author_id = (select auth.uid()) and (select private.is_staff())
    )
  );

create policy "quiz_answer_keys_insert_owner_or_admin" on public.quiz_answer_keys
  for insert to authenticated
  with check (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and exists (
        select 1 from public.quiz_questions qq
          join public.quizzes q on q.id = qq.quiz_id
         where qq.id = question_id and q.author_id = (select auth.uid()) and (select private.is_staff())
      )
    )
  );

create policy "quiz_answer_keys_update_owner_or_admin" on public.quiz_answer_keys
  for update to authenticated
  using (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and exists (
        select 1 from public.quiz_questions qq
          join public.quizzes q on q.id = qq.quiz_id
         where qq.id = question_id and q.author_id = (select auth.uid()) and (select private.is_staff())
      )
    )
  )
  with check (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and exists (
        select 1 from public.quiz_questions qq
          join public.quizzes q on q.id = qq.quiz_id
         where qq.id = question_id and q.author_id = (select auth.uid()) and (select private.is_staff())
      )
    )
  );

create policy "quiz_answer_keys_delete_owner_or_admin" on public.quiz_answer_keys
  for delete to authenticated
  using (
    (select private.is_admin())
    or (
      not (select private.is_active_banned())
      and exists (
        select 1 from public.quiz_questions qq
          join public.quizzes q on q.id = qq.quiz_id
         where qq.id = question_id and q.author_id = (select auth.uid()) and (select private.is_staff())
      )
    )
  );

drop policy if exists "quiz_results_delete_own_or_admin" on public.quiz_results;
create policy "quiz_results_delete_own_or_admin" on public.quiz_results
  for delete to authenticated
  using (
    (select private.is_admin())
    or (user_id = (select auth.uid()) and not (select private.is_active_banned()))
  );

-- 7.7 BOOKS
drop policy if exists "books_insert_staff" on public.books;
create policy "books_insert_staff" on public.books
  for insert to authenticated
  with check (
    added_by = (select auth.uid())
    and (
      (select private.is_admin())
      or ((select private.is_staff()) and not (select private.is_active_banned()))
    )
  );

drop policy if exists "books_update_owner_or_admin" on public.books;
create policy "books_update_owner_or_admin" on public.books
  for update to authenticated
  using (
    (select private.is_admin())
    or (added_by = (select auth.uid()) and (select private.is_staff()) and not (select private.is_active_banned()))
  )
  with check (
    (select private.is_admin())
    or (added_by = (select auth.uid()) and (select private.is_staff()) and not (select private.is_active_banned()))
  );

drop policy if exists "books_delete_owner_or_admin" on public.books;
create policy "books_delete_owner_or_admin" on public.books
  for delete to authenticated
  using (
    (select private.is_admin())
    or (added_by = (select auth.uid()) and (select private.is_staff()) and not (select private.is_active_banned()))
  );

-- 7.8 FAVORITES & CONTACT_MESSAGES
drop policy if exists "favorites_insert_own" on public.favorites;
create policy "favorites_insert_own" on public.favorites
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  );

drop policy if exists "favorites_delete_own" on public.favorites;
create policy "favorites_delete_own" on public.favorites
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  );

drop policy if exists "contact_messages_insert_anyone" on public.contact_messages;
create policy "contact_messages_insert_anyone" on public.contact_messages
  for insert to anon, authenticated
  with check (
    status = 'new'
    and (user_id is null or user_id = (select auth.uid()))
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  );

notify pgrst, 'reload schema';
