-- =====================================================================
--  Bi Ders! — Supabase veritabanı şeması
--  PostgreSQL 15+ / Supabase (Postgres best practices uyumlu)
--
--  Kullanım: Supabase Dashboard > SQL Editor > bu dosyanın tamamını
--  yapıştırıp çalıştırın. Betik tekrar çalıştırılabilir (idempotent)
--  olacak şekilde yazılmıştır.
--
--  İçerik:
--    1. Uzantılar ve özel (Data API'ye kapalı) `private` şeması
--    2. Enum tipleri
--    3. Tablolar ve ilişkiler (tüm FK + RLS + kısmi indeksler)
--    4. Yardımcı fonksiyonlar (`private` şemasında, search_path sabit)
--    5. Tetikleyiciler (yeni kullanıcı profili, sayaçlar, yetki korumaları)
--    6. RPC fonksiyonları (test gönderme / puanlama, görüntülenme & indirme sayaçları)
--    7. Row Level Security (RLS) politikaları (initPlan sarmalı, çakışmasız)
--    8. Storage bucket'ları (DEVRE DIŞI / OPSİYONEL — Cloudflare R2 kullanılır)
--    9. Başlangıç verileri (kategoriler)
--
--  İlk admin kullanıcısını atamak için (SQL Editor'de, service role ile):
--    update public.profiles set role = 'admin'
--    where id = (select id from auth.users where email = 'siz@ornek.com');
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. UZANTILAR VE ÖZEL ŞEMA
-- ---------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm  with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, anon;

-- Tablo CHECK kısıtlarında kullanılmak üzere güvenli URL doğrulayıcı:
-- Yalnızca NULL, güvenli http(s):// adresleri ve tek '/' ile başlayan kök-bağıl
-- depolama/varlık yolları kabul edilir (javascript:, data:, blob:, // ve .. reddedilir).
create or replace function private.is_safe_storage_or_http_url(p_url text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_url is null
      or (
        char_length(p_url) between 1 and 2048
        and p_url = btrim(p_url)
        and p_url !~ '[[:cntrl:][:space:]<>''"\\]'
        and (
          p_url ~* '^https?://[a-z0-9][a-z0-9.-]*(:[0-9]{1,5})?([/?#].*)?$'
          or (
            p_url ~ '^/[a-zA-Z0-9._/-]+$'
            and p_url not like '//%'
            and p_url not like '%..%'
          )
        )
      );
$$;

revoke all on function private.is_safe_storage_or_http_url(text) from public;
grant execute on function private.is_safe_storage_or_http_url(text) to anon, authenticated, service_role;


-- ---------------------------------------------------------------------
-- 2. ENUM BENZERİ TİPLER
--    (CHECK kısıtları yerine enum kullanılır; tip güvenliği sağlar.)
-- ---------------------------------------------------------------------
do $$ begin
  create type public.user_role as enum ('student', 'teacher', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.content_type as enum ('lesson', 'article', 'video', 'document');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.content_status as enum ('draft', 'pending', 'published', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.difficulty_level as enum ('easy', 'medium', 'hard');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.favorite_item_type as enum ('content', 'book', 'quiz', 'forum_topic');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.message_status as enum ('new', 'read', 'replied', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.report_status as enum ('open', 'reviewing', 'resolved', 'dismissed');
exception when duplicate_object then null; end $$;


-- ---------------------------------------------------------------------
-- 3. TABLOLAR VE İNDEKSLER
-- ---------------------------------------------------------------------

-- 3.1 PROFILES — auth.users ile birebir ilişkili kullanıcı profili
create table if not exists public.profiles (
  id                  uuid primary key references auth.users (id) on delete cascade,
  full_name           text check (char_length(full_name) <= 120),
  username            text unique check (username ~ '^[a-z0-9_\.]{3,30}$'),
  avatar_url          text constraint profiles_avatar_url_safe_chk check (private.is_safe_storage_or_http_url(avatar_url)),
  bio                 text check (char_length(bio) <= 500),
  school              text check (char_length(school) <= 160),
  grade               text check (char_length(grade) <= 40),
  role                public.user_role not null default 'student',
  requested_teacher   boolean not null default false,
  study_seconds       int not null default 0 constraint profiles_study_seconds_nonneg_chk check (study_seconds >= 0),
  current_streak      int not null default 0 constraint profiles_current_streak_nonneg_chk check (current_streak >= 0),
  longest_streak      int not null default 0 constraint profiles_longest_streak_nonneg_chk check (longest_streak >= 0),
  last_streak_date    date,
  daily_study_seconds int not null default 0 constraint profiles_daily_study_seconds_nonneg_chk check (daily_study_seconds >= 0),
  daily_study_date    date,
  is_banned           boolean not null default false,
  banned_until        timestamptz,
  ban_reason          text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
comment on table public.profiles is 'Kullanıcı profilleri. role: student (varsayılan), teacher, admin; requested_teacher: öğretmenlik başvurusu; study_seconds/daily_study_*: çalışma süresi takibi; current_streak/longest_streak/last_streak_date: günlük seri; is_banned/banned_until/ban_reason: yönetici kısıtlaması.';

-- 3.2 CATEGORIES — dersler / konular (Ortaokul müfredatı: Türkçe, Matematik, Fen Bilimleri, ...)
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  name        text not null check (char_length(name) between 2 and 80),
  description text check (char_length(description) <= 300),
  icon        text,
  color       text,
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now()
);

-- 3.3 CONTENTS — ders notu, konu anlatımı, video, doküman
create table if not exists public.contents (
  id            uuid primary key default gen_random_uuid(),
  author_id     uuid not null references public.profiles (id) on delete cascade,
  category_id   uuid references public.categories (id) on delete set null,
  title         text not null check (char_length(title) between 3 and 200),
  slug          text not null unique check (slug ~ '^[a-z0-9-]{3,220}$'),
  summary       text check (char_length(summary) <= 500),
  body          text,
  type          public.content_type   not null default 'lesson',
  status        public.content_status not null default 'draft',
  grade         text,                     -- örn: '5. Sınıf', '6. Sınıf', '7. Sınıf', '8. Sınıf / LGS'
  cover_url     text constraint contents_cover_url_safe_chk check (private.is_safe_storage_or_http_url(cover_url)),
  file_url      text constraint contents_file_url_safe_chk  check (private.is_safe_storage_or_http_url(file_url)),
  video_url     text constraint contents_video_url_safe_chk check (private.is_safe_storage_or_http_url(video_url)),
  tags          text[] not null default '{}',
  view_count    int not null default 0 check (view_count >= 0),
  download_count int not null default 0 check (download_count >= 0),
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  search_vector tsvector generated always as (
    setweight(to_tsvector('turkish'::regconfig, coalesce(title, '')), 'A') ||
    setweight(to_tsvector('turkish'::regconfig, coalesce(summary, '')), 'B') ||
    setweight(to_tsvector('turkish'::regconfig, coalesce(body, '')), 'C')
  ) stored
);
create index if not exists contents_category_idx on public.contents (category_id);
create index if not exists contents_author_idx   on public.contents (author_id);
create index if not exists contents_status_idx   on public.contents (status, published_at desc);
create index if not exists contents_search_idx   on public.contents using gin (search_vector);
create index if not exists contents_tags_idx     on public.contents using gin (tags);

-- 3.4 FORUM_TOPICS — forum konuları
create table if not exists public.forum_topics (
  id               uuid primary key default gen_random_uuid(),
  author_id        uuid not null references public.profiles (id) on delete cascade,
  category_id      uuid references public.categories (id) on delete set null,
  title            text not null check (char_length(title) between 5 and 200),
  body             text not null check (char_length(body) between 10 and 20000),
  tags             text[] not null default '{}',
  is_pinned        boolean not null default false,  -- yalnızca öğretmen/admin
  is_locked        boolean not null default false,  -- yalnızca öğretmen/admin
  is_hidden        boolean not null default false,  -- moderasyon, yalnızca öğretmen/admin
  is_solved        boolean not null default false,
  deletion_requested_at timestamptz,               -- öğretmen silme talebi (yönetici onayı bekler)
  deletion_requested_by uuid,
  reply_count      int not null default 0 check (reply_count >= 0),
  view_count       int not null default 0 check (view_count >= 0),
  like_count       int not null default 0 check (like_count >= 0),
  last_activity_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists forum_topics_activity_idx on public.forum_topics (is_pinned desc, last_activity_at desc);
create index if not exists forum_topics_category_idx on public.forum_topics (category_id);
create index if not exists forum_topics_author_idx   on public.forum_topics (author_id);
create index if not exists forum_topics_title_trgm   on public.forum_topics using gin (title extensions.gin_trgm_ops);

-- 3.5 FORUM_REPLIES — forum cevapları
create table if not exists public.forum_replies (
  id          uuid primary key default gen_random_uuid(),
  topic_id    uuid not null references public.forum_topics (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 2 and 10000),
  is_accepted boolean not null default false,       -- konu sahibi veya öğretmen/admin
  is_hidden   boolean not null default false,       -- moderasyon
  deletion_requested_at timestamptz,                -- öğretmen silme talebi (yönetici onayı bekler)
  deletion_requested_by uuid,
  like_count  int not null default 0 check (like_count >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists forum_replies_topic_idx          on public.forum_replies (topic_id, created_at);
create index if not exists forum_replies_author_idx         on public.forum_replies (author_id);
create index if not exists forum_replies_topic_accepted_idx on public.forum_replies (topic_id) where is_accepted;

-- 3.5b FORUM_LIKES — forum konu ve cevap beğenileri (yalnızca toggle_forum_like() RPC ile yazılır)
create table if not exists public.forum_likes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  target_type text not null check (target_type in ('topic', 'reply')),
  target_id   uuid not null,
  created_at  timestamptz not null default now(),
  unique (user_id, target_type, target_id)
);
create index if not exists forum_likes_target_idx on public.forum_likes (target_type, target_id);

-- 3.6 QUIZZES — testler
create table if not exists public.quizzes (
  id                 uuid primary key default gen_random_uuid(),
  author_id          uuid not null references public.profiles (id) on delete cascade,
  category_id        uuid references public.categories (id) on delete set null,
  title              text not null check (char_length(title) between 3 and 200),
  slug               text not null unique check (slug ~ '^[a-z0-9-]{3,220}$'),
  description        text check (char_length(description) <= 1000),
  grade              text,
  difficulty         public.difficulty_level not null default 'medium',
  time_limit_minutes int check (time_limit_minutes between 1 and 300),
  is_published       boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists quizzes_category_idx          on public.quizzes (category_id);
create index if not exists quizzes_author_idx            on public.quizzes (author_id);
create index if not exists quizzes_published_created_idx on public.quizzes (created_at desc) where is_published;

-- 3.7 QUIZ_QUESTIONS — soru metni ve şıklar (doğru cevap BURADA DEĞİL)
create table if not exists public.quiz_questions (
  id         uuid primary key default gen_random_uuid(),
  quiz_id    uuid not null references public.quizzes (id) on delete cascade,
  question   text not null check (char_length(question) between 3 and 4000),
  image_url  text constraint quiz_questions_image_url_safe_chk check (private.is_safe_storage_or_http_url(image_url)),
  options    jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists quiz_questions_quiz_idx on public.quiz_questions (quiz_id, sort_order);

-- 3.8 QUIZ_ANSWER_KEYS — doğru cevaplar ayrı tabloda tutulur; öğrenciler
--     doğrudan okuyamaz. Puanlama submit_quiz() RPC fonksiyonu ile yapılır.
create table if not exists public.quiz_answer_keys (
  question_id    uuid primary key references public.quiz_questions (id) on delete cascade,
  correct_option smallint not null check (correct_option between 0 and 5),
  explanation    text check (char_length(explanation) <= 4000)
);

-- 3.9 QUIZ_RESULTS — test sonuçları (yalnızca submit_quiz() ile eklenir)
create table if not exists public.quiz_results (
  id               uuid primary key default gen_random_uuid(),
  quiz_id          uuid not null references public.quizzes (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  score            int not null check (score >= 0),
  total            int not null check (total >= 0),
  answers          jsonb not null default '{}'::jsonb constraint quiz_results_answers_size_chk check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 8192),
  duration_seconds int check (duration_seconds >= 0),
  created_at       timestamptz not null default now()
);
create index if not exists quiz_results_user_idx on public.quiz_results (user_id, created_at desc);
create index if not exists quiz_results_quiz_idx on public.quiz_results (quiz_id);

-- 3.10 BOOKS — kitaplar / PDF kaynaklar
create table if not exists public.books (
  id             uuid primary key default gen_random_uuid(),
  added_by       uuid references public.profiles (id) on delete set null,
  category_id    uuid references public.categories (id) on delete set null,
  title          text not null check (char_length(title) between 2 and 200),
  author         text check (char_length(author) <= 200),
  publisher      text check (char_length(publisher) <= 200),
  isbn           text check (isbn ~ '^[0-9Xx-]{10,17}$'),
  description    text check (char_length(description) <= 3000),
  grade          text,
  cover_url      text constraint books_cover_url_safe_chk    check (private.is_safe_storage_or_http_url(cover_url)),    -- Cloudflare R2 CDN URL (https://cdn.biders.org/...)
  file_url       text constraint books_file_url_safe_chk     check (private.is_safe_storage_or_http_url(file_url)),     -- Cloudflare R2 CDN URL (https://cdn.biders.org/...)
  external_url   text constraint books_external_url_safe_chk check (private.is_safe_storage_or_http_url(external_url)),
  page_count     int check (page_count > 0),
  published_year int check (published_year between 1800 and 2100),
  is_published   boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists books_category_idx          on public.books (category_id);
create index if not exists books_added_by_idx          on public.books (added_by);
create index if not exists books_published_created_idx on public.books (created_at desc) where is_published;
create index if not exists books_title_trgm            on public.books using gin (title extensions.gin_trgm_ops);

-- 3.11 FAVORITES — kullanıcı favorileri (çok biçimli: içerik, kitap, test, konu)
create table if not exists public.favorites (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  item_type  public.favorite_item_type not null,
  item_id    uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, item_type, item_id)
);
create index if not exists favorites_user_idx on public.favorites (user_id, created_at desc);
create index if not exists favorites_item_idx on public.favorites (item_type, item_id);

-- 3.12 CONTACT_MESSAGES — iletişim formu
create table if not exists public.contact_messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles (id) on delete set null,
  name       text not null check (char_length(name) between 2 and 120),
  email      text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  subject    text check (char_length(subject) <= 200),
  message    text not null check (char_length(message) between 10 and 5000),
  status     public.message_status not null default 'new',
  created_at timestamptz not null default now()
);
create index if not exists contact_messages_status_idx        on public.contact_messages (status, created_at desc);
create index if not exists contact_messages_user_idx          on public.contact_messages (user_id);
create index if not exists contact_messages_created_idx       on public.contact_messages (created_at desc);
create index if not exists contact_messages_email_created_idx on public.contact_messages (lower(email), created_at desc);

-- 3.13 REPORTS — uygunsuz forum içerik şikâyetleri (moderasyon)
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

-- 3.13b NOTIFICATIONS — uygulama içi bildirimler (forum yanıtı, yorum beğenisi, sistem)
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
create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread_idx  on public.notifications (user_id, created_at desc) where not is_read;
create index if not exists notifications_actor_idx        on public.notifications (actor_id);

-- 3.14 MEVCUT VERİTABANLARI İÇİN İDEMPOTENT SÜTUN, URL VE JSONB KISIT EŞİTLEMESİ
alter table public.profiles add column if not exists requested_teacher boolean not null default false;
alter table public.profiles add column if not exists study_seconds int not null default 0;
alter table public.profiles add column if not exists current_streak int not null default 0;
alter table public.profiles add column if not exists longest_streak int not null default 0;
alter table public.profiles add column if not exists last_streak_date date;
alter table public.profiles add column if not exists daily_study_seconds int not null default 0;
alter table public.profiles add column if not exists daily_study_date date;
alter table public.profiles add column if not exists is_banned boolean not null default false;
alter table public.profiles add column if not exists banned_until timestamptz;
alter table public.profiles add column if not exists ban_reason text;
create index if not exists profiles_requested_teacher_idx on public.profiles (created_at desc) where requested_teacher and role = 'student';
create index if not exists profiles_is_banned_idx on public.profiles (banned_until) where is_banned;

-- Eski reports tablosu şemasından yeni target_type / target_id yapısına idempotent geçiş
drop trigger if exists reports_updated_at on public.reports;
drop index if exists public.reports_resolved_by_idx;
do $$
declare
  c record;
begin
  alter table public.reports add column if not exists target_type text;
  alter table public.reports add column if not exists target_id uuid;
  alter table public.reports add column if not exists target_user_id uuid references public.profiles (id) on delete set null;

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

alter table public.contents      add column if not exists download_count int not null default 0;
alter table public.forum_topics  add column if not exists deletion_requested_at timestamptz;
alter table public.forum_topics  add column if not exists deletion_requested_by uuid;
alter table public.forum_topics  add column if not exists like_count int not null default 0;
alter table public.forum_replies add column if not exists deletion_requested_at timestamptz;
alter table public.forum_replies add column if not exists deletion_requested_by uuid;
alter table public.forum_replies add column if not exists like_count int not null default 0;
create index if not exists forum_topics_pending_deletion_idx  on public.forum_topics  (deletion_requested_at desc) where deletion_requested_at is not null;
create index if not exists forum_replies_pending_deletion_idx on public.forum_replies (deletion_requested_at desc) where deletion_requested_at is not null;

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
  if not exists (
    select 1 from pg_constraint
     where conname = 'contents_download_count_nonneg_chk'
       and conrelid = 'public.contents'::regclass
  ) then
    alter table public.contents
      add constraint contents_download_count_nonneg_chk check (download_count >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'forum_topics_like_count_nonneg_chk'
       and conrelid = 'public.forum_topics'::regclass
  ) then
    alter table public.forum_topics
      add constraint forum_topics_like_count_nonneg_chk check (like_count >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'forum_replies_like_count_nonneg_chk'
       and conrelid = 'public.forum_replies'::regclass
  ) then
    alter table public.forum_replies
      add constraint forum_replies_like_count_nonneg_chk check (like_count >= 0);
  end if;
end $$;

update public.contents
   set download_count = view_count
 where download_count = 0
   and view_count > 0
   and tags && array[
     'module:sunular',
     'module:ders-notlari',
     'module:yazililar',
     'module:sinavlar',
     'module:evraklar'
   ];

update public.profiles       set avatar_url   = null where avatar_url   is not null and not private.is_safe_storage_or_http_url(avatar_url);
update public.contents       set cover_url    = null where cover_url    is not null and not private.is_safe_storage_or_http_url(cover_url);
update public.contents       set file_url     = null where file_url     is not null and not private.is_safe_storage_or_http_url(file_url);
update public.contents       set video_url    = null where video_url    is not null and not private.is_safe_storage_or_http_url(video_url);
update public.quiz_questions set image_url    = null where image_url    is not null and not private.is_safe_storage_or_http_url(image_url);
update public.books          set cover_url    = null where cover_url    is not null and not private.is_safe_storage_or_http_url(cover_url);
update public.books          set file_url     = null where file_url     is not null and not private.is_safe_storage_or_http_url(file_url);
update public.books          set external_url = null where external_url is not null and not private.is_safe_storage_or_http_url(external_url);

alter table public.profiles drop constraint if exists profiles_avatar_url_safe_chk;
alter table public.profiles add constraint profiles_avatar_url_safe_chk
  check (private.is_safe_storage_or_http_url(avatar_url));

alter table public.contents drop constraint if exists contents_cover_url_safe_chk;
alter table public.contents add constraint contents_cover_url_safe_chk
  check (private.is_safe_storage_or_http_url(cover_url));

alter table public.contents drop constraint if exists contents_file_url_safe_chk;
alter table public.contents add constraint contents_file_url_safe_chk
  check (private.is_safe_storage_or_http_url(file_url));

alter table public.contents drop constraint if exists contents_video_url_safe_chk;
alter table public.contents add constraint contents_video_url_safe_chk
  check (private.is_safe_storage_or_http_url(video_url));

alter table public.quiz_questions drop constraint if exists quiz_questions_image_url_safe_chk;
alter table public.quiz_questions add constraint quiz_questions_image_url_safe_chk
  check (private.is_safe_storage_or_http_url(image_url));

alter table public.books drop constraint if exists books_cover_url_safe_chk;
alter table public.books add constraint books_cover_url_safe_chk
  check (private.is_safe_storage_or_http_url(cover_url));

alter table public.books drop constraint if exists books_file_url_safe_chk;
alter table public.books add constraint books_file_url_safe_chk
  check (private.is_safe_storage_or_http_url(file_url));

alter table public.books drop constraint if exists books_external_url_safe_chk;
alter table public.books add constraint books_external_url_safe_chk
  check (private.is_safe_storage_or_http_url(external_url));

alter table public.quiz_results drop constraint if exists quiz_results_answers_size_chk;
alter table public.quiz_results add constraint quiz_results_answers_size_chk
  check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 8192);


-- ---------------------------------------------------------------------
-- 4. YARDIMCI FONKSİYONLAR (private şemada — Data API'ye açık değil)
--    SECURITY DEFINER: RLS politikaları içinde profiles tablosunu
--    sorgularken sonsuz özyinelemeyi engeller. search_path sabitlenir.
-- ---------------------------------------------------------------------
create or replace function private.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid());
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select role = 'admin' from public.profiles where id = (select auth.uid())), false);
$$;

-- Öğretmen veya admin
create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select role in ('teacher', 'admin') from public.profiles where id = (select auth.uid())), false);
$$;

-- Sunucu tarafı (service_role / SQL Editor) bağlamı mı?
create or replace function private.is_service_context()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'role'), '') = 'service_role'
      or current_user in ('postgres', 'supabase_admin', 'service_role');
$$;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function private.current_user_role() from public;
grant execute on function private.current_user_role() to authenticated, anon;

revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to authenticated, anon;

revoke all on function private.is_staff() from public;
grant execute on function private.is_staff() to authenticated, anon;

revoke all on function private.is_service_context() from public;
grant execute on function private.is_service_context() to authenticated, anon;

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
       set current_streak   = v_next_cur,
           longest_streak   = v_next_long,
           last_streak_date = greatest(coalesce(v_last, v_today), v_today)
     where id = p_user_id;
  end if;
end;
$$;

revoke all on function private.record_daily_streak_activity(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. TETİKLEYİCİLER
-- ---------------------------------------------------------------------

-- 5.1 Yeni kullanıcı kaydında otomatik profil oluşturma.
--     Google OAuth meta verisinden full_name/name ve avatar_url/picture otomatik çekilir.
--     ROL ASLA kullanıcı meta verisinden alınmaz; her zaman 'student'.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name   text;
  v_avatar text;
begin
  v_name := left(
    btrim(
      coalesce(
        nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
        nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
        split_part(new.email, '@', 1)
      )
    ),
    120
  );
  v_avatar := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'avatar_url'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'picture'), '')
  );

  insert into public.profiles (id, full_name, avatar_url, role)
  values (
    new.id,
    nullif(v_name, ''),
    case
      when private.is_safe_storage_or_http_url(v_avatar)
      then v_avatar
      else null
    end,
    'student'
  )
  on conflict (id) do update
    set full_name  = coalesce(nullif(btrim(public.profiles.full_name), ''), excluded.full_name),
        avatar_url = coalesce(nullif(btrim(public.profiles.avatar_url), ''), excluded.avatar_url);
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- 5.2 Rol yükseltme, çalışma süresi, seri ve ban alanı koruması: yalnızca admin (veya service_role / SECURITY DEFINER RPC)
--     rol, study_seconds, günlük seri ve kısıtlama alanlarını değiştirebilir.
-- Bilinçli olarak SECURITY INVOKER: current_user çağıran rolü (authenticated) göstermeli.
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

-- 5.3 Forum moderasyon alanlarını koruma (pin/kilit/gizle/sayaç/zaman damgaları)
-- Bilinçli olarak SECURITY INVOKER: current_user çağıran rolü (authenticated) göstermeli.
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
    new.like_count := 0;
    if not private.is_staff() then
      new.is_pinned := false;
      new.is_locked := false;
      new.is_hidden := false;
      new.reply_count := 0;
      new.view_count := 0;
    end if;
    return new;
  end if;

  if new.created_at is distinct from old.created_at
     or new.like_count is distinct from old.like_count then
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

drop trigger if exists forum_topics_protect on public.forum_topics;
create trigger forum_topics_protect
  before insert or update on public.forum_topics
  for each row execute function private.protect_forum_topic_fields();

-- 5.4 Forum cevabı alan koruması: is_accepted yalnızca konu sahibi / personel
-- Bilinçli olarak SECURITY INVOKER: current_user çağıran rolü (authenticated) göstermeli.
create or replace function private.protect_forum_reply_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  topic_owner uuid;
begin
  if private.is_service_context() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.like_count := 0;
  elsif new.like_count is distinct from old.like_count then
    raise exception 'Bu alanları değiştirme yetkiniz yok.' using errcode = '42501';
  end if;

  if private.is_admin() then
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

drop trigger if exists forum_replies_protect on public.forum_replies;
create trigger forum_replies_protect
  before insert or update on public.forum_replies
  for each row execute function private.protect_forum_reply_fields();

-- 5.5 Forum sayaçları (cevap sayısı, son etkinlik)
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

drop trigger if exists forum_replies_stats on public.forum_replies;
create trigger forum_replies_stats
  after insert or delete on public.forum_replies
  for each row execute function private.update_topic_reply_stats();

-- 5.6 Cevap kabul edilince veya silinince konunun "çözüldü" durumunu eşitle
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

drop trigger if exists forum_replies_solved on public.forum_replies;
create trigger forum_replies_solved
  after update of is_accepted or delete on public.forum_replies
  for each row execute function private.sync_topic_solved();

-- 5.6b Forum beğeni sayacını atomik eşitleme ve silinen konu/yorum beğenilerini temizleme
create or replace function private.sync_forum_like_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := coalesce(new.target_type, old.target_type);
  v_id   uuid := coalesce(new.target_id, old.target_id);
  v_cnt  int;
begin
  select count(*)::int
    into v_cnt
    from public.forum_likes
   where target_type = v_type
     and target_id = v_id;

  if v_type = 'topic' then
    update public.forum_topics set like_count = v_cnt where id = v_id;
  elsif v_type = 'reply' then
    update public.forum_replies set like_count = v_cnt where id = v_id;
  end if;
  return null;
end;
$$;

revoke all on function private.sync_forum_like_count() from public, anon, authenticated;

drop trigger if exists forum_likes_sync_count on public.forum_likes;
create trigger forum_likes_sync_count
  after insert or delete on public.forum_likes
  for each row execute function private.sync_forum_like_count();

create or replace function private.cleanup_forum_topic_refs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.forum_likes where target_type = 'topic' and target_id = old.id;
  delete from public.favorites   where item_type = 'forum_topic' and item_id = old.id;
  return null;
end;
$$;

revoke all on function private.cleanup_forum_topic_refs() from public, anon, authenticated;

drop trigger if exists forum_topics_cleanup_refs on public.forum_topics;
create trigger forum_topics_cleanup_refs
  after delete on public.forum_topics
  for each row execute function private.cleanup_forum_topic_refs();

create or replace function private.cleanup_forum_reply_refs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.forum_likes where target_type = 'reply' and target_id = old.id;
  return null;
end;
$$;

revoke all on function private.cleanup_forum_reply_refs() from public, anon, authenticated;

drop trigger if exists forum_replies_cleanup_refs on public.forum_replies;
create trigger forum_replies_cleanup_refs
  after delete on public.forum_replies
  for each row execute function private.cleanup_forum_reply_refs();

-- 5.7 İçerik alanlarını koruma (view_count, download_count, created_at, author_id, published_at manipülasyonu engeli)
-- Bilinçli olarak SECURITY INVOKER: increment_view / increment_resource_downloads (SECURITY DEFINER) çağrılarında is_service_context() true döner.
create or replace function private.protect_content_fields()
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
    new.view_count := 0;
    new.download_count := 0;
    new.created_at := now();
    if not private.is_admin() then
      new.author_id := (select auth.uid());
      new.published_at := null;
    end if;
    return new;
  end if;

  if new.view_count is distinct from old.view_count
     or new.download_count is distinct from old.download_count
     or new.created_at is distinct from old.created_at then
    raise exception 'Bu alanları değiştirme yetkiniz yok.' using errcode = '42501';
  end if;

  if not private.is_admin() then
    if new.author_id is distinct from old.author_id
       or new.published_at is distinct from old.published_at then
      raise exception 'Bu alanları değiştirme yetkiniz yok.' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists contents_protect on public.contents;
create trigger contents_protect
  before insert or update on public.contents
  for each row execute function private.protect_content_fields();

-- 5.7b İçerik yayınlanınca published_at doldur (alfabetik olarak contents_protect sonrasında çalışır)
create or replace function private.set_published_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists contents_published_at on public.contents;
create trigger contents_published_at
  before insert or update on public.contents
  for each row execute function private.set_published_at();

-- 5.8 updated_at tetikleyicileri
do $$
declare
  t text;
begin
  foreach t in array array['profiles', 'contents', 'forum_topics', 'forum_replies', 'quizzes', 'books']
  loop
    execute format('drop trigger if exists %I_updated_at on public.%I', t, t);
    execute format('create trigger %I_updated_at before update on public.%I for each row execute function private.set_updated_at()', t, t);
  end loop;
end $$;

-- 5.8b Bildirim alan koruması ve otomatik forum bildirim tetikleyicileri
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

-- 5.8c Rapor doğrulama + hız sınırı ve test sonucu günlük seri tetikleyicisi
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

-- 5.9 İletişim formu (contact_messages) dakikalık hız sınırı tetikleyicisi
create or replace function private.enforce_contact_message_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := coalesce(new.user_id, (select auth.uid()));
  v_email        text := lower(btrim(new.email));
  v_user_count   int  := 0;
  v_email_count  int  := 0;
  v_global_count int  := 0;
begin
  if private.is_service_context() then
    return new;
  end if;

  -- Geçmiş zaman damgası gönderilerek hız sınırının aşılmasını önle
  new.created_at := now();

  if v_uid is not null then
    select count(*)
      into v_user_count
      from public.contact_messages
     where user_id = v_uid
       and created_at > now() - interval '1 minute';

    if v_user_count >= 3 then
      raise exception 'Çok sık mesaj gönderiyorsunuz. Lütfen bir dakika bekleyip tekrar deneyin.'
        using errcode = 'P0001';
    end if;
  end if;

  select count(*)
    into v_email_count
    from public.contact_messages
   where lower(email) = v_email
     and created_at > now() - interval '1 minute';

  if v_email_count >= 2 then
    raise exception 'Bu e-posta adresiyle çok sık mesaj gönderildi. Lütfen bir dakika bekleyip tekrar deneyin.'
      using errcode = 'P0001';
  end if;

  select count(*)
    into v_global_count
    from public.contact_messages
   where created_at > now() - interval '1 minute';

  if v_global_count >= 20 then
    raise exception 'İletişim formu şu anda yoğun. Lütfen bir dakika bekleyip tekrar deneyin.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_contact_message_rate_limit() from public, anon, authenticated;

drop trigger if exists contact_messages_rate_limit on public.contact_messages;
create trigger contact_messages_rate_limit
  before insert on public.contact_messages
  for each row execute function private.enforce_contact_message_rate_limit();


-- ---------------------------------------------------------------------
-- 6. RPC FONKSİYONLARI
-- ---------------------------------------------------------------------

-- 6.1 Test gönderme ve sunucu tarafında puanlama.
--     p_answers: {"<question_id>": <secilen_sik_indeksi>, ...}
--     Güvenlik: 8192 bayt JSONB sınırı, dakikalık hız sınırı ve yalnızca
--     bu sınava ait geçerli soru ID'lerinin kaydedilmesi kuralı uygulanır.
--     Dönüş: puan, toplam ve soru bazında doğru cevap + açıklama.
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

-- 6.2 Görüntülenme sayacı (RLS'yi aşmadan güvenli artış)
create or replace function public.increment_view(p_table text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_table = 'contents' then
    update public.contents set view_count = view_count + 1 where id = p_id and status = 'published';
  elsif p_table = 'forum_topics' then
    -- tetikleyici korumasını aşmak için doğrudan güncelleme (definer bağlamı)
    update public.forum_topics set view_count = view_count + 1 where id = p_id and not is_hidden;
  else
    raise exception 'Geçersiz tablo.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.increment_view(text, uuid) from public;
grant execute on function public.increment_view(text, uuid) to anon, authenticated;

-- 6.2b Kaynak/materyal indirme sayacı (RLS'yi aşmadan güvenli atomik artış)
create or replace function public.increment_resource_downloads(resource_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  update public.contents
     set download_count = download_count + 1
   where id = resource_id
     and status = 'published'
  returning download_count into v_count;

  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.increment_resource_downloads(uuid) from public;
grant execute on function public.increment_resource_downloads(uuid) to anon, authenticated;

-- 6.3 Öğretmen/yönetici: içeriği gizler ve "silinme bekliyor" olarak işaretler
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

-- 6.4 Yönetici: silinme talebini iptal eder, içeriği tekrar görünür yapar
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

-- 6.5 Forum konu veya yorum beğenisini atomik olarak ekler/kaldırır ve güncel sayacı döner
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

-- 6.6 Kullanıcı çalışma süresi ve günlük seri sayacı (gün içinde >= 300 sn olunca seriyi günceller)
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

-- 6.7 Herkese açık kullanıcı profili ve gizlilik korumalı detaylar (anon + authenticated)
--     email, is_banned, banned_until ve ban_reason yalnızca admin veya profil sahibine döner.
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

-- 6.8 Yönetici: kullanıcı hesabını kısıtlama (süreli veya süresiz ban)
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

-- 6.9 Yönetici: kullanıcı kısıtlamasını (ban) kaldırma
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

-- 6.10 Yönetici: kullanıcı hesabını (auth.users + bağlı profil) kalıcı olarak silme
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

  -- Supabase Storage üzerinde kullanıcıya ait kalıntı nesne varsa silme engellenmesin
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

-- 6.11 Yönetici: kullanıcı listesi (auth.users e-posta bilgisiyle birlikte yalnızca admine döner)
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


-- ---------------------------------------------------------------------
-- 7. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.categories        enable row level security;
alter table public.contents          enable row level security;
alter table public.forum_topics      enable row level security;
alter table public.forum_replies     enable row level security;
alter table public.forum_likes       enable row level security;
alter table public.quizzes           enable row level security;
alter table public.quiz_questions    enable row level security;
alter table public.quiz_answer_keys  enable row level security;
alter table public.quiz_results      enable row level security;
alter table public.books             enable row level security;
alter table public.favorites         enable row level security;
alter table public.contact_messages  enable row level security;
alter table public.reports           enable row level security;
alter table public.notifications     enable row level security;

-- 7.1 PROFILES
-- KVKK Koruması: anon rolü public.profiles tablosundan yalnızca (id, full_name, avatar_url, role)
-- sütunlarını okuyabilir; school, grade, bio, username ve zaman damgaları anonim erişime kapalıdır.
revoke all on table public.profiles from public, anon;
grant select (id, full_name, avatar_url, role) on table public.profiles to anon;
grant select, insert, update, delete on table public.profiles to authenticated;

drop policy if exists "profiles_select_public" on public.profiles;
create policy "profiles_select_public" on public.profiles
  for select to anon, authenticated
  using (true);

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

drop policy if exists "profiles_delete_admin" on public.profiles;
create policy "profiles_delete_admin" on public.profiles
  for delete to authenticated
  using ((select private.is_admin()));

-- 7.2 CATEGORIES (ayrı INSERT/UPDATE/DELETE — SELECT ile çakışma yok)
drop policy if exists "categories_select_all" on public.categories;
create policy "categories_select_all" on public.categories
  for select to anon, authenticated
  using (true);

drop policy if exists "categories_write_admin" on public.categories;
drop policy if exists "categories_insert_admin" on public.categories;
create policy "categories_insert_admin" on public.categories
  for insert to authenticated
  with check ((select private.is_admin()));

drop policy if exists "categories_update_admin" on public.categories;
create policy "categories_update_admin" on public.categories
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "categories_delete_admin" on public.categories;
create policy "categories_delete_admin" on public.categories
  for delete to authenticated
  using ((select private.is_admin()));

-- 7.3 CONTENTS
drop policy if exists "contents_select_published_or_owner" on public.contents;
create policy "contents_select_published_or_owner" on public.contents
  for select to anon, authenticated
  using (status = 'published' or author_id = (select auth.uid()) or (select private.is_admin()));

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

-- 7.4 FORUM_TOPICS (silinme bekleyen içerik yalnızca admine görünür)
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

drop policy if exists "forum_topics_delete_owner_or_staff" on public.forum_topics;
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

-- 7.5 FORUM_REPLIES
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

drop policy if exists "forum_replies_delete_owner_or_staff" on public.forum_replies;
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

-- 7.5b FORUM_LIKES (okuma: yalnızca kendi beğenileri; yazma/silme yalnızca toggle_forum_like() RPC üzerinden)
revoke all on table public.forum_likes from public, anon, authenticated;
grant select on table public.forum_likes to authenticated;

drop policy if exists "forum_likes_select_own" on public.forum_likes;
create policy "forum_likes_select_own" on public.forum_likes
  for select to authenticated
  using (user_id = (select auth.uid()));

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
-- Doğrudan INSERT / UPDATE / DELETE GRANT izinleri bilinçli olarak kapalıdır: sayaç tutarlılığı toggle_forum_like() ile sağlanır.

-- 7.6 QUIZZES
drop policy if exists "quizzes_select_published_or_owner" on public.quizzes;
create policy "quizzes_select_published_or_owner" on public.quizzes
  for select to anon, authenticated
  using (is_published or author_id = (select auth.uid()) or (select private.is_admin()));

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

-- 7.7 QUIZ_QUESTIONS (görünürlük testten devralınır; ayrı INSERT/UPDATE/DELETE)
drop policy if exists "quiz_questions_select_if_quiz_visible" on public.quiz_questions;
create policy "quiz_questions_select_if_quiz_visible" on public.quiz_questions
  for select to anon, authenticated
  using (exists (select 1 from public.quizzes q where q.id = quiz_id));

drop policy if exists "quiz_questions_write_owner_or_admin" on public.quiz_questions;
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

-- 7.8 QUIZ_ANSWER_KEYS (yalnızca test sahibi öğretmen ve admin)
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
revoke all on public.quiz_answer_keys from anon;

-- 7.9 QUIZ_RESULTS (ekleme yalnızca submit_quiz() üzerinden)
drop policy if exists "quiz_results_select_own_or_quiz_owner" on public.quiz_results;
create policy "quiz_results_select_own_or_quiz_owner" on public.quiz_results
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_admin())
    or exists (select 1 from public.quizzes q where q.id = quiz_id and q.author_id = (select auth.uid()))
  );

drop policy if exists "quiz_results_delete_own_or_admin" on public.quiz_results;
create policy "quiz_results_delete_own_or_admin" on public.quiz_results
  for delete to authenticated
  using (
    (select private.is_admin())
    or (user_id = (select auth.uid()) and not (select private.is_active_banned()))
  );
revoke insert, update on public.quiz_results from anon, authenticated;
-- INSERT / UPDATE politikası bilinçli olarak YOK: sonuç manipülasyonu engellenir.

-- 7.10 BOOKS
drop policy if exists "books_select_published" on public.books;
create policy "books_select_published" on public.books
  for select to anon, authenticated
  using (is_published or added_by = (select auth.uid()) or (select private.is_admin()));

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

-- 7.11 FAVORITES (yalnızca sahibi — Data API erişimi için açık GRANT + RLS)
revoke all on table public.favorites from public, anon, authenticated;
grant select, insert, delete on table public.favorites to authenticated;

drop policy if exists "favorites_select_own" on public.favorites;
create policy "favorites_select_own" on public.favorites
  for select to authenticated
  using (user_id = (select auth.uid()));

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

-- 7.12 CONTACT_MESSAGES (herkes gönderebilir, yalnızca admin okur)
--      Not: anon kullanıcı insert sonrası .select() ile satırı geri OKUYAMAZ;
--      istemcide insert çağrısını .select() olmadan yapın.
drop policy if exists "contact_messages_insert_anyone" on public.contact_messages;
create policy "contact_messages_insert_anyone" on public.contact_messages
  for insert to anon, authenticated
  with check (
    status = 'new'
    and (user_id is null or user_id = (select auth.uid()))
    and ((select private.is_admin()) or not (select private.is_active_banned()))
  );

drop policy if exists "contact_messages_select_admin" on public.contact_messages;
create policy "contact_messages_select_admin" on public.contact_messages
  for select to authenticated
  using ((select private.is_admin()));

drop policy if exists "contact_messages_update_admin" on public.contact_messages;
create policy "contact_messages_update_admin" on public.contact_messages
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

grant delete on table public.contact_messages to authenticated;

drop policy if exists "contact_messages_delete_admin" on public.contact_messages;
create policy "contact_messages_delete_admin" on public.contact_messages
  for delete to authenticated
  using ((select private.is_admin()));

-- 7.13 REPORTS (banlı olmayan üyeler ekleyebilir; yalnızca admin okuyup güncelleyip silebilir)
--      Not: normal üye insert sonrası .select() ile satırı geri OKUYAMAZ;
--      istemcide insert çağrısını .select() olmadan yapın.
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

-- 7.14 NOTIFICATIONS (yalnızca kendi bildirimlerini okur / is_read günceller / siler)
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


-- ---------------------------------------------------------------------
-- 8. STORAGE BUCKET'LARI (DEVRE DIŞI / OPSİYONEL)
--    Dosya yükleme ve barındırma katmanı Cloudflare R2'ye taşınmıştır
--    (bkz. workers/r2-upload/). Veritabanı tablolarında (contents, books,
--    profiles) yalnızca Cloudflare R2 CDN dosya URL'leri tutulur.
--    Yalnızca geriye dönük Supabase Storage kullanmak isterseniz aşağıdaki
--    yorum bloğunu açabilirsiniz.
-- ---------------------------------------------------------------------
/*
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars',           'avatars',           true,    2097152, array['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  ('content-files',     'content-files',     true,   52428800, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'video/mp4']),
  ('book-covers',       'book-covers',       true,    5242880, array['image/png', 'image/jpeg', 'image/webp']),
  ('book-files',        'book-files',        false, 104857600, array['application/pdf', 'application/epub+zip']),
  ('forum-attachments', 'forum-attachments', true,    5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 8.1 avatars — herkes okur, kullanıcı yalnızca kendi klasörüne yazar
drop policy if exists "avatars_read_all" on storage.objects;
create policy "avatars_read_all" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'avatars');

drop policy if exists "avatars_insert_own" on storage.objects;
create policy "avatars_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars_update_own" on storage.objects;
create policy "avatars_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars_delete_own" on storage.objects;
create policy "avatars_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin())));

-- 8.2 content-files — herkes okur, öğretmen/admin kendi klasörüne yazar
drop policy if exists "content_files_read_all" on storage.objects;
create policy "content_files_read_all" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'content-files');

drop policy if exists "content_files_insert_staff" on storage.objects;
create policy "content_files_insert_staff" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'content-files' and (select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "content_files_update_staff" on storage.objects;
create policy "content_files_update_staff" on storage.objects
  for update to authenticated
  using (bucket_id = 'content-files' and (((select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text) or (select private.is_admin())))
  with check (bucket_id = 'content-files' and (((select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text) or (select private.is_admin())));

drop policy if exists "content_files_delete_staff" on storage.objects;
create policy "content_files_delete_staff" on storage.objects
  for delete to authenticated
  using (bucket_id = 'content-files' and (((select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text) or (select private.is_admin())));

-- 8.3 book-covers — herkes okur, öğretmen/admin yazar
drop policy if exists "book_covers_read_all" on storage.objects;
create policy "book_covers_read_all" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'book-covers');

drop policy if exists "book_covers_insert_staff" on storage.objects;
create policy "book_covers_insert_staff" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'book-covers' and (select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "book_covers_update_staff" on storage.objects;
create policy "book_covers_update_staff" on storage.objects
  for update to authenticated
  using (bucket_id = 'book-covers' and (((select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text) or (select private.is_admin())))
  with check (bucket_id = 'book-covers' and (((select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text) or (select private.is_admin())));

drop policy if exists "book_covers_delete_staff" on storage.objects;
create policy "book_covers_delete_staff" on storage.objects
  for delete to authenticated
  using (bucket_id = 'book-covers' and (((select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text) or (select private.is_admin())));

-- 8.4 book-files — ÖZEL bucket: yalnızca giriş yapmış kullanıcılar okur
drop policy if exists "book_files_read_auth" on storage.objects;
create policy "book_files_read_auth" on storage.objects
  for select to authenticated
  using (bucket_id = 'book-files');

drop policy if exists "book_files_insert_staff" on storage.objects;
create policy "book_files_insert_staff" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'book-files' and (select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "book_files_update_staff" on storage.objects;
create policy "book_files_update_staff" on storage.objects
  for update to authenticated
  using (bucket_id = 'book-files' and (((select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text) or (select private.is_admin())))
  with check (bucket_id = 'book-files' and (((select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text) or (select private.is_admin())));

drop policy if exists "book_files_delete_staff" on storage.objects;
create policy "book_files_delete_staff" on storage.objects
  for delete to authenticated
  using (bucket_id = 'book-files' and (((select private.is_staff()) and (storage.foldername(name))[1] = (select auth.uid())::text) or (select private.is_admin())));

-- 8.5 forum-attachments — herkes okur, giriş yapan kullanıcı kendi klasörüne yazar
drop policy if exists "forum_attachments_read_all" on storage.objects;
create policy "forum_attachments_read_all" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'forum-attachments');

drop policy if exists "forum_attachments_insert_own" on storage.objects;
create policy "forum_attachments_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'forum-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "forum_attachments_delete_own_or_staff" on storage.objects;
create policy "forum_attachments_delete_own_or_staff" on storage.objects
  for delete to authenticated
  using (bucket_id = 'forum-attachments' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_staff())));
*/


-- ---------------------------------------------------------------------
-- 9. REALTIME PUBLICATION
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'forum_replies'
  ) then
    alter publication supabase_realtime add table public.forum_replies;
  end if;
end $$;


-- ---------------------------------------------------------------------
-- 10. BAŞLANGIÇ VERİLERİ (Ortaokul Müfredatı — 7 Temel Ders)
-- ---------------------------------------------------------------------
do $$
declare
  v_turkce uuid;
  v_fen uuid;
  v_sosyal uuid;
  v_inkilap uuid;
  v_legacy_slugs text[] := array['fizik', 'kimya', 'biyoloji', 'edebiyat', 'tarih', 'cografya'];
begin
  insert into public.categories (slug, name, description, icon, color, sort_order) values
    ('turkce',          'Türkçe',                              'Okuma anlama, dil bilgisi, paragraf ve yazma becerileri',         'languages',     '#9A3B8C', 1),
    ('matematik',       'Matematik',                           'Sayılar, işlemler, cebir, geometri ve veri analizi',              'sigma',         '#2F55D4', 2),
    ('fen-bilimleri',   'Fen Bilimleri',                       'Canlılar, madde, kuvvet, enerji ve Dünya ile evren',              'flask-conical', '#0E7C66', 3),
    ('sosyal-bilgiler', 'Sosyal Bilgiler',                     'Tarih, coğrafya, kültür, haklar ve vatandaşlık',                  'globe',         '#B4441C', 4),
    ('ingilizce',       'İngilizce',                           'Kelime bilgisi, dil bilgisi, diyalog ve okuma becerileri',        'book-a',        '#1F6E8C', 5),
    ('din-kulturu',     'Din Kültürü',                         'İnanç, ibadet, ahlak ve değerler eğitimi',                        'moon-star',     '#7A4E12', 6),
    ('inkilap-tarihi',  'T.C. İnkılap Tarihi ve Atatürkçülük', 'Millî Mücadele, Cumhuriyet dönemi, Atatürk ilke ve inkılapları',  'landmark',      '#9E1B32', 7)
  on conflict (slug) do update set
    name        = excluded.name,
    description = excluded.description,
    icon        = excluded.icon,
    color       = excluded.color,
    sort_order  = excluded.sort_order;

  select id into v_turkce  from public.categories where slug = 'turkce';
  select id into v_fen     from public.categories where slug = 'fen-bilimleri';
  select id into v_sosyal  from public.categories where slug = 'sosyal-bilgiler';
  select id into v_inkilap from public.categories where slug = 'inkilap-tarihi';

  -- Eski lise kategorilerine bağlı kayıt varsa yeni ortaokul derslerine güvenli eşle
  update public.contents c
     set category_id = case old_cat.slug
                         when 'fizik'    then v_fen
                         when 'kimya'    then v_fen
                         when 'biyoloji' then v_fen
                         when 'tarih'    then v_inkilap
                         when 'cografya' then v_sosyal
                         when 'edebiyat' then v_turkce
                         else null
                       end
    from public.categories old_cat
   where c.category_id = old_cat.id
     and old_cat.slug = any(v_legacy_slugs);

  update public.forum_topics ft
     set category_id = case old_cat.slug
                         when 'fizik'    then v_fen
                         when 'kimya'    then v_fen
                         when 'biyoloji' then v_fen
                         when 'tarih'    then v_inkilap
                         when 'cografya' then v_sosyal
                         when 'edebiyat' then v_turkce
                         else null
                       end
    from public.categories old_cat
   where ft.category_id = old_cat.id
     and old_cat.slug = any(v_legacy_slugs);

  update public.quizzes q
     set category_id = case old_cat.slug
                         when 'fizik'    then v_fen
                         when 'kimya'    then v_fen
                         when 'biyoloji' then v_fen
                         when 'tarih'    then v_inkilap
                         when 'cografya' then v_sosyal
                         when 'edebiyat' then v_turkce
                         else null
                       end
    from public.categories old_cat
   where q.category_id = old_cat.id
     and old_cat.slug = any(v_legacy_slugs);

  update public.books b
     set category_id = case old_cat.slug
                         when 'fizik'    then v_fen
                         when 'kimya'    then v_fen
                         when 'biyoloji' then v_fen
                         when 'tarih'    then v_inkilap
                         when 'cografya' then v_sosyal
                         when 'edebiyat' then v_turkce
                         else null
                       end
    from public.categories old_cat
   where b.category_id = old_cat.id
     and old_cat.slug = any(v_legacy_slugs);

  delete from public.categories
   where slug = any(v_legacy_slugs);
end $$;

-- Eksik profil satırlarını (varsa) auth.users üzerinden idempotent olarak tamamla;
-- böylece favorites / forum_likes FK (profiles.id) ihlali oluşmaz.
insert into public.profiles (id, full_name, role)
select
  u.id,
  nullif(
    left(
      btrim(
        coalesce(
          nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
          nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
          split_part(coalesce(u.email, ''), '@', 1)
        )
      ),
      120
    ),
    ''
  ),
  'student'
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

-- Mevcut forum beğenilerini sayaç sütunlarıyla eşitle
update public.forum_topics t
   set like_count = s.cnt
  from (
    select target_id, count(*)::int as cnt
      from public.forum_likes
     where target_type = 'topic'
     group by target_id
  ) s
 where t.id = s.target_id
   and t.like_count is distinct from s.cnt;

update public.forum_replies r
   set like_count = s.cnt
  from (
    select target_id, count(*)::int as cnt
      from public.forum_likes
     where target_type = 'reply'
     group by target_id
  ) s
 where r.id = s.target_id
   and r.like_count is distinct from s.cnt;

notify pgrst, 'reload schema';

-- =====================================================================
--  Şema sonu
-- =====================================================================
