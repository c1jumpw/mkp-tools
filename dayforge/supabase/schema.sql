-- =============================================================================
-- DayForge database schema
-- VERSION: v6 (2026-12-14)
-- =============================================================================
-- Everything DayForge stores lives in its own Postgres schema, `dayforge`, so
-- it can share a Supabase project with other tools (since v2 it lives in the
-- shared "mkp-tools" project next to PingPath, Circuit Book and My PD) without
-- name clashes. The app reaches it with createClient(..., { db: { schema:
-- 'dayforge' } }) (src/lib/supabaseClient.js), and the schema must be listed
-- under Project Settings -> Data API -> Exposed schemas.
--
-- Run this once in the project's SQL Editor (Dashboard -> SQL Editor -> New
-- query). Safe to re-run: every statement is guarded.
--
-- REVISION HISTORY
--   v1  initial      Tables in `public`; later features added by migrations
--                    002-009 (kept in migrations/ for the old standalone
--                    project, lmrbqkhefzbsnfxlszbs).
--   v2  2026-11-22  Moved to the `dayforge` schema for the shared mkp-tools
--                    project; storage policies renamed "DayForge: ..."; the
--                    admin is added by hand, no sign-up trigger (see the
--                    admin section);
--                    grants for the Data API at the end.
--   v3  2026-12-09  Keep-style Notes: notes.title, notes.archived,
--                    notes.trashed_at (+ index), same as migrations/010.
--   v4  2026-12-09  Calendar connections: calendar_connections,
--                    calendar_feeds, feed_tasks(token), same as
--                    migrations/011.
--   v5  2026-12-09  Calendar policies created only if missing (no drop
--                    policy / revoke), matching migrations/011 v2.
--   v6  2026-12-14  Playbook, playbook_history (+ trigger), notes.sorted_at,
--                    sort_feedback and core_queue, with the seeded playbook,
--                    mirroring migrations/012.
-- =============================================================================

create schema if not exists dayforge;
-- Unqualified names below are created in (and resolved from) dayforge.
set search_path = dayforge, public, extensions;

-- Tasks: to-dos, reminders, and events, scheduled or unscheduled, one-off or recurring.
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  notes text,
  type text not null default 'todo' check (type in ('todo', 'reminder', 'event')),
  category text not null default 'personal' check (category in ('personal', 'work')),
  pinned boolean not null default false,
  date date,                       -- null = unscheduled (lives in the tray) or an undated pinned reminder
  start_time time,                 -- null = no specific time (all-day / tray item)
  duration_minutes integer not null default 30,
  completed boolean not null default false,   -- used for non-recurring tasks
  recurrence text not null default 'none' check (recurrence in ('none', 'daily', 'weekly')),
  recurrence_days int[] default '{}',         -- 0=Sun..6=Sat, used when recurrence = 'weekly'
  created_at timestamptz not null default now()
);

-- Per-date completion state for recurring task instances.
create table if not exists task_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  date date not null,
  completed_at timestamptz not null default now(),
  unique (task_id, date)
);

-- Reusable routine templates (e.g. "Morning Routine", "Gym Day").
create table if not exists routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

-- Items within a routine template.
create table if not exists routine_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  routine_id uuid not null references routines(id) on delete cascade,
  title text not null,
  category text not null default 'personal' check (category in ('personal', 'work')),
  type text not null default 'todo' check (type in ('todo', 'reminder', 'event')),
  start_time time,
  duration_minutes integer not null default 30,
  sort_order integer not null default 0
);

alter table tasks enable row level security;
alter table task_completions enable row level security;
alter table routines enable row level security;
alter table routine_items enable row level security;

drop policy if exists "own tasks" on tasks;
create policy "own tasks" on tasks for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own completions" on task_completions;
create policy "own completions" on task_completions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own routines" on routines;
create policy "own routines" on routines for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own routine items" on routine_items;
create policy "own routine items" on routine_items for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists tasks_user_date_idx on tasks (user_id, date);
create index if not exists completions_user_task_date_idx on task_completions (user_id, task_id, date);
create index if not exists routine_items_routine_idx on routine_items (routine_id, sort_order);

-- =============================================================================
-- Voice notes (added in migrations/002_voice_notes.sql for already-deployed
-- projects; included here too so a FRESH install gets the same schema in one
-- pass). See that migration file's comments for the full explanation.
-- =============================================================================
alter table tasks add column if not exists voice_note_path text;
alter table tasks add column if not exists voice_note_transcript text;
alter table tasks add column if not exists voice_note_duration_seconds integer;

insert into storage.buckets (id, name, public)
values ('voice-notes', 'voice-notes', false)
on conflict (id) do nothing;

drop policy if exists "DayForge: own voice note objects select" on storage.objects;
create policy "DayForge: own voice note objects select" on storage.objects for select
  using (bucket_id = 'voice-notes' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "DayForge: own voice note objects insert" on storage.objects;
create policy "DayForge: own voice note objects insert" on storage.objects for insert
  with check (bucket_id = 'voice-notes' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "DayForge: own voice note objects delete" on storage.objects;
create policy "DayForge: own voice note objects delete" on storage.objects for delete
  using (bucket_id = 'voice-notes' and (storage.foldername(name))[1] = auth.uid()::text);

-- =============================================================================
-- Notes / notepad (added in migrations/003_notes.sql for already-deployed
-- projects; included here too so a FRESH install gets the same schema in one
-- pass). See that migration file's comments for the full explanation.
-- =============================================================================
create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  converted boolean not null default false,
  converted_task_id uuid references tasks(id) on delete set null,
  color text,
  pinned boolean not null default false,
  label_ids uuid[] not null default '{}',  -- ids from note_labels below; empty = unlabeled (migration 008)
  title text,                              -- NULL = older note whose first line is its title (migration 010)
  archived boolean not null default false, -- listed under Archive (migration 010)
  trashed_at timestamptz,                  -- in Trash since; deleted for good after 7 days (migration 010)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table notes enable row level security;

drop policy if exists "own notes" on notes;
create policy "own notes" on notes for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists notes_user_created_idx on notes (user_id, created_at desc);
create index if not exists notes_user_pinned_created_idx on notes (user_id, pinned desc, created_at desc);
create index if not exists notes_label_ids_gin on notes using gin (label_ids);
-- An existing project created from schema v2 gets the three columns above here
-- (create table if not exists won't add them).
alter table notes add column if not exists title text;
alter table notes add column if not exists archived boolean not null default false;
alter table notes add column if not exists trashed_at timestamptz;
create index if not exists notes_user_trashed_idx on notes (user_id, trashed_at) where trashed_at is not null;

-- =============================================================================
-- Note labels / categories (added in migrations/008_note_labels.sql for
-- already-deployed projects; included here so a FRESH install gets it in one
-- pass). A note can carry several labels via notes.label_ids above. See that
-- migration's comments for the full design rationale.
-- =============================================================================
create table if not exists note_labels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table note_labels enable row level security;

drop policy if exists "own note labels" on note_labels;
create policy "own note labels" on note_labels for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create unique index if not exists note_labels_user_name_uniq on note_labels (user_id, lower(name));

-- Removes a label from every note that has it, then deletes the label, in one
-- transaction. Runs with the caller's permissions (RLS still applies).
create or replace function delete_note_label(p_label_id uuid)
returns void
language sql
security invoker
set search_path = dayforge, public
as $$
  update notes
     set label_ids = array_remove(label_ids, p_label_id)
   where user_id = auth.uid()
     and p_label_id = any(label_ids);
  delete from note_labels
   where id = p_label_id
     and user_id = auth.uid();
$$;

grant execute on function delete_note_label(uuid) to authenticated;

-- =============================================================================
-- Labeled file attachments for tasks and notes — any file type, not just
-- images (added across migrations/004_entry_images.sql and
-- migrations/005_generic_attachments.sql for already-deployed projects;
-- included here in its FINAL form so a fresh install gets it in one pass,
-- without needing the create-then-rename history those migrations show).
-- The bucket is still named 'entry-images' for historical reasons (see
-- migration 005's note on why it wasn't renamed) even though it holds any
-- file type — an internal technical name, not shown to users.
-- =============================================================================
create table if not exists task_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  storage_path text not null,
  label text,
  mime_type text,
  original_filename text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists note_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  note_id uuid not null references notes(id) on delete cascade,
  storage_path text not null,
  label text,
  mime_type text,
  original_filename text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table task_attachments enable row level security;
alter table note_attachments enable row level security;

drop policy if exists "own task attachments" on task_attachments;
create policy "own task attachments" on task_attachments for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own note attachments" on note_attachments;
create policy "own note attachments" on note_attachments for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists task_attachments_task_idx on task_attachments (task_id, sort_order);
create index if not exists note_attachments_note_idx on note_attachments (note_id, sort_order);

insert into storage.buckets (id, name, public)
values ('entry-images', 'entry-images', false)
on conflict (id) do nothing;

drop policy if exists "DayForge: own entry image objects select" on storage.objects;
create policy "DayForge: own entry image objects select" on storage.objects for select
  using (bucket_id = 'entry-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "DayForge: own entry image objects insert" on storage.objects;
create policy "DayForge: own entry image objects insert" on storage.objects for insert
  with check (bucket_id = 'entry-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "DayForge: own entry image objects delete" on storage.objects;
create policy "DayForge: own entry image objects delete" on storage.objects for delete
  using (bucket_id = 'entry-images' and (storage.foldername(name))[1] = auth.uid()::text);


-- =============================================================================
-- Admin roles (added in migrations/009_admin_roles.sql for existing installs;
-- included here so a fresh install gets them in one pass). Admins see
-- ⋮ › Admin (change log, every change, admins list) and admin-only items in
-- What's new. The first admin is added by hand (see "First admin" below).
-- See the migration's header for the security model.
-- =============================================================================
create table if not exists dayforge.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table dayforge.app_admins enable row level security;
-- Intentionally no policies: direct table access is denied to the app.

-- ---- is_admin(): is the signed-in account an admin? ------------------------
create or replace function dayforge.is_admin()
returns boolean
language sql
stable
security definer
set search_path = dayforge, public
as $$
  select exists (select 1 from dayforge.app_admins where user_id = auth.uid());
$$;

-- ---- list_admins(): admins only ---------------------------------------------
create or replace function dayforge.list_admins()
returns table (user_id uuid, email text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = dayforge, public
as $$
begin
  if not dayforge.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return query
    select a.user_id, u.email::text, a.created_at
    from dayforge.app_admins a
    join auth.users u on u.id = a.user_id
    order by a.created_at;
end;
$$;

-- ---- add_admin(email): admins only ------------------------------------------
create or replace function dayforge.add_admin(p_email text)
returns void
language plpgsql
security definer
set search_path = dayforge, public
as $$
declare
  v_id uuid;
begin
  if not dayforge.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select id into v_id from auth.users where lower(email) = lower(btrim(p_email)) limit 1;
  if v_id is null then
    raise exception 'No DayForge account uses that email yet. Ask them to sign up first.' using errcode = 'P0002';
  end if;
  insert into dayforge.app_admins (user_id, added_by) values (v_id, auth.uid())
  on conflict (user_id) do nothing;
end;
$$;

-- ---- remove_admin(user_id): admins only, never the last one -----------------
create or replace function dayforge.remove_admin(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = dayforge, public
as $$
begin
  if not dayforge.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if (select count(*) from dayforge.app_admins) <= 1
     and exists (select 1 from dayforge.app_admins where user_id = p_user_id) then
    raise exception 'Keep at least one admin.' using errcode = 'P0001';
  end if;
  delete from dayforge.app_admins where user_id = p_user_id;
end;
$$;

-- Only signed-in accounts may call these (each one checks admin itself).
revoke all on function dayforge.is_admin() from public, anon;
revoke all on function dayforge.list_admins() from public, anon;
revoke all on function dayforge.add_admin(text) from public, anon;
revoke all on function dayforge.remove_admin(uuid) from public, anon;
grant execute on function dayforge.is_admin() to authenticated;
grant execute on function dayforge.list_admins() to authenticated;
grant execute on function dayforge.add_admin(text) to authenticated;
grant execute on function dayforge.remove_admin(uuid) to authenticated;

-- ---- First admin ------------------------------------------------------------
-- Not picked automatically: in a shared project the first account in
-- auth.users may belong to another tool. Make the DayForge owner admin once:
--   insert into dayforge.app_admins (user_id)
--   select id from auth.users where lower(email) = lower('<owner email>');

-- No sign-up trigger: in a shared project a trigger on auth.users would run
-- for every tool's sign-ups (and block them all if this schema broke). Add
-- the first admin by hand, as above.
-- Projects that ran migration 009 have a trigger dayforge_claim_first_admin
-- on auth.users calling public.claim_first_admin(); it only ever acts on the
-- very first account, so it's harmless there.

-- =============================================================================
-- Calendar connections (added in migrations/011_calendar_connections.sql for
-- already-deployed projects). Other calendars shown in DayForge (private .ics
-- links, fetched by the dayforge-ical edge function) and the private DayForge
-- feed token (served by the dayforge-feed edge function via feed_tasks).
-- See that migration's comments for the security notes.
-- =============================================================================
create table if not exists dayforge.calendar_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null default 'ical' check (kind in ('ical')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  url text not null check (url ~* '^https://' and char_length(url) <= 2000),
  color text check (color is null or color ~* '^#[0-9a-f]{6}$'),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

alter table dayforge.calendar_connections enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'dayforge' and tablename = 'calendar_connections' and policyname = 'own calendar connections') then
    create policy "own calendar connections" on dayforge.calendar_connections for all
      using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;
create index if not exists calendar_connections_user_idx on dayforge.calendar_connections (user_id, created_at);

create table if not exists dayforge.calendar_feeds (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

alter table dayforge.calendar_feeds enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'dayforge' and tablename = 'calendar_feeds' and policyname = 'own calendar feed') then
    create policy "own calendar feed" on dayforge.calendar_feeds for all
      using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;

grant select, insert, update, delete on dayforge.calendar_connections, dayforge.calendar_feeds to authenticated;

-- The DayForge feed: one account's timed tasks, looked up by its token.
create or replace function dayforge.feed_tasks(p_token uuid)
returns table (
  id uuid, title text, notes text, category text, type text, date date, start_time time,
  duration_minutes integer, recurrence text, recurrence_days integer[], completed boolean
)
language sql
stable
security definer
set search_path = dayforge, pg_temp
as $$
  select t.id, t.title, t.notes, t.category, t.type, t.date, t.start_time,
         t.duration_minutes, t.recurrence, t.recurrence_days, t.completed
    from dayforge.tasks t
    join dayforge.calendar_feeds f on f.user_id = t.user_id
   where f.token = p_token
     and t.pinned = false
     and t.date is not null
     and t.start_time is not null
$$;

-- Callable without a sign-in (the token is the key). No revoke from public:
-- anon and authenticated are granted anyway, and keeping this file free of
-- drop/revoke statements lets it run through tools that hold those back.
grant execute on function dayforge.feed_tasks(uuid) to anon, authenticated;


-- =============================================================================
-- Playbook and Sort notes (added in migrations/012_playbook_and_sorting.sql
-- for already-deployed projects; included here so a FRESH install gets it in
-- one pass). See that migration's comments for the design.
-- =============================================================================
-- ---- playbook ---------------------------------------------------------------
create table if not exists dayforge.playbook (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('place', 'activity', 'rule')),
  key           text not null unique check (key ~ '^[a-z0-9-]{2,60}$'),
  title         text not null check (char_length(btrim(title)) between 1 and 100),
  summary       text not null default '' check (char_length(summary) <= 1200),  -- place: what goes here; activity: what it means; rule: the rule
  details       text not null default '' check (char_length(details) <= 1200),  -- how to write it up / what to include
  title_pattern text not null default '' check (char_length(title_pattern) <= 160),
  size          text not null default '' check (size in ('', 'A', 'B', 'C', 'varies')),
  system        text not null default 'dayforge' check (system in ('dayforge', 'core')),  -- places: where it lives
  target        text not null default '' check (char_length(target) <= 160),  -- dayforge: task|dated|pinned|note:<label>; core: "space slug › project"
  places        text[] not null default '{}',  -- activities: keys of their usual places
  examples      text not null default '' check (char_length(examples) <= 1200),
  sort          integer not null default 100,
  active        boolean not null default true,
  updated_at    timestamptz not null default now(),
  updated_by    uuid default auth.uid()
);
alter table dayforge.playbook enable row level security;
create index if not exists playbook_kind_sort_idx on dayforge.playbook (kind, sort);

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'dayforge' and tablename = 'playbook' and policyname = 'read playbook') then
    create policy "read playbook" on dayforge.playbook for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'dayforge' and tablename = 'playbook' and policyname = 'admins add to playbook') then
    create policy "admins add to playbook" on dayforge.playbook for insert to authenticated with check (dayforge.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'dayforge' and tablename = 'playbook' and policyname = 'admins change playbook') then
    create policy "admins change playbook" on dayforge.playbook for update to authenticated using (dayforge.is_admin()) with check (dayforge.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'dayforge' and tablename = 'playbook' and policyname = 'admins remove from playbook') then
    create policy "admins remove from playbook" on dayforge.playbook for delete to authenticated using (dayforge.is_admin());
  end if;
end $$;
grant select, insert, update, delete on dayforge.playbook to authenticated;

-- ---- playbook_history (written by the trigger below) -------------------------
create table if not exists dayforge.playbook_history (
  id          bigint generated always as identity primary key,
  entry_id    uuid not null,
  entry_key   text not null,
  action      text not null check (action in ('insert', 'update', 'delete')),
  snapshot    jsonb not null,  -- the row as it was BEFORE the change (after, for an insert)
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);
alter table dayforge.playbook_history enable row level security;
create index if not exists playbook_history_entry_idx on dayforge.playbook_history (entry_id, changed_at desc);
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'dayforge' and tablename = 'playbook_history' and policyname = 'admins read playbook history') then
    create policy "admins read playbook history" on dayforge.playbook_history for select to authenticated using (dayforge.is_admin());
  end if;
end $$;
grant select on dayforge.playbook_history to authenticated;

-- Records every playbook change; stamps updated_at / updated_by on changes.
create or replace function dayforge.playbook_log()
returns trigger
language plpgsql
security definer
set search_path = dayforge, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into dayforge.playbook_history (entry_id, entry_key, action, snapshot, changed_by)
    values (new.id, new.key, 'insert', to_jsonb(new), auth.uid());
    return new;
  elsif tg_op = 'UPDATE' then
    new.updated_at := now();
    new.updated_by := auth.uid();
    insert into dayforge.playbook_history (entry_id, entry_key, action, snapshot, changed_by)
    values (old.id, old.key, 'update', to_jsonb(old), auth.uid());
    return new;
  else
    insert into dayforge.playbook_history (entry_id, entry_key, action, snapshot, changed_by)
    values (old.id, old.key, 'delete', to_jsonb(old), auth.uid());
    return old;
  end if;
end;
$$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'playbook_log_ins' and tgrelid = 'dayforge.playbook'::regclass) then
    create trigger playbook_log_ins after insert on dayforge.playbook for each row execute function dayforge.playbook_log();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'playbook_log_upd' and tgrelid = 'dayforge.playbook'::regclass) then
    create trigger playbook_log_upd before update on dayforge.playbook for each row execute function dayforge.playbook_log();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'playbook_log_del' and tgrelid = 'dayforge.playbook'::regclass) then
    create trigger playbook_log_del after delete on dayforge.playbook for each row execute function dayforge.playbook_log();
  end if;
end $$;

-- ---- notes.sorted_at --------------------------------------------------------
alter table dayforge.notes add column if not exists sorted_at timestamptz;

-- ---- sort_feedback -----------------------------------------------------------
create table if not exists dayforge.sort_feedback (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  note_id          uuid,
  item             text not null check (char_length(item) <= 400),
  suggested_kind   text not null default '',
  suggested_place  text not null default '',
  final_kind       text not null default '',
  final_place      text not null default '',
  outcome          text not null check (outcome in ('accepted', 'changed', 'skipped')),
  created_at       timestamptz not null default now()
);
alter table dayforge.sort_feedback enable row level security;
create index if not exists sort_feedback_user_idx on dayforge.sort_feedback (user_id, created_at desc);
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'dayforge' and tablename = 'sort_feedback' and policyname = 'own sort feedback') then
    create policy "own sort feedback" on dayforge.sort_feedback for all to authenticated
      using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;
grant select, insert, update, delete on dayforge.sort_feedback to authenticated;

-- ---- core_queue ---------------------------------------------------------------
create table if not exists dayforge.core_queue (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  note_id     uuid,
  place_key   text not null,
  place_name  text not null default '',
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  details     text not null default '' check (char_length(details) <= 4000),
  due         date,
  status      text not null default 'waiting' check (status in ('waiting', 'sent', 'dismissed')),
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);
alter table dayforge.core_queue enable row level security;
create index if not exists core_queue_user_idx on dayforge.core_queue (user_id, status, created_at desc);
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'dayforge' and tablename = 'core_queue' and policyname = 'own core queue') then
    create policy "own core queue" on dayforge.core_queue for all to authenticated
      using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;
grant select, insert, update, delete on dayforge.core_queue to authenticated;

-- ---- Seed: the playbook as of 2026-12-14 (only keys that are missing) --------
insert into dayforge.playbook (kind, key, title, summary, details, title_pattern, size, system, target, places, examples, sort)
select v.kind, v.key, v.title, v.summary, v.details, v.title_pattern, v.size, v.system, v.target, v.places, v.examples, v.sort
from (values
  -- Places in DayForge (MK's personal space, MKP)
  ('place', 'dayforge-dated', 'DayForge › Planner (a day or time)',
   'Things only you do, tied to a day or a time: appointments, errands, calls you make yourself.',
   'Give it the date, and a start time and length when there is one.', '', '', 'dayforge', 'dated', '{}'::text[],
   'Dentist Thursday 3pm; Pick up suit on Friday', 10),
  ('place', 'dayforge-unscheduled', 'DayForge › Unscheduled',
   'Your own personal to-dos with no day yet, usually quick (A) ones you will do yourself.',
   'A clear title is enough. Add a date later by dragging it onto the planner.', '', '', 'dayforge', 'task', '{}',
   'Order printer ink; Call the bank about the card', 20),
  ('place', 'dayforge-pinned', 'DayForge › Pinned reminders',
   'Things to keep in mind that have no time slot: deadlines coming up, birthdays, renewals.',
   'Write the date into the title when there is one ("due Jan 15").', '', '', 'dayforge', 'pinned', '{}',
   'Car registration due Jan 15; Mom''s birthday Sunday', 30),
  ('place', 'dayforge-ideas', 'DayForge › Notes · Idea',
   'Personal ideas worth keeping that are not actions yet. Business ideas go to that business''s Lightbulb in MKC Core.',
   'Keep it as a note labeled Idea, one idea per note.', '', '', 'dayforge', 'note:Idea', '{}',
   'Idea: weekend cooking class with the kids', 40),
  ('place', 'dayforge-reference', 'DayForge › Notes · Reference',
   'Information to keep that is not an action: lists, addresses, details for later.',
   'Keep it as a note labeled Reference. Never keep passwords or card numbers in notes.', '', '', 'dayforge', 'note:Reference', '{}',
   'Gate code location; Shoe sizes for the kids', 50),
  -- Places in MKC Core
  ('place', 'core-super-admin-tasks', 'MKC Core › Super Admin › Projects & Tasks',
   'Upper-management work that affects one or several entities of the MKC: business growth, finances, accounts, high-level initiatives.',
   'Follow the detail rubric for its size.', '', '', 'core', 'super-admin › Projects & Tasks', '{}',
   'Review Q1 subscriptions across entities; Renew the business insurance', 100),
  ('place', 'core-super-admin-lightbulb', 'MKC Core › Super Admin › Lightbulb',
   'Ideas for the MKC as a whole: growth, structure, new initiatives.',
   'One idea per item, with what made you think of it.', '', '', 'core', 'super-admin › Lightbulb', '{}', '', 110),
  ('place', 'core-super-admin-systems', 'MKC Core › Super Admin › Process & System Creation',
   'New or changed SOPs, systems and workflows.',
   'Say which process, what is wrong or missing, and who uses it.', '', '', 'core', 'super-admin › Process & System Creation', '{}', '', 120),
  ('place', 'core-requests', 'MKC Core › Super Admin › Digital Team · Requests',
   'Work to hand to the digital team or a bot (delegate: matrix III), and anything with no better place yet, such as JTG work until JTG has a tasks project in MKC Core.',
   'Name it "Verb — what", say which entity it is for, and give a due date when there is one.', '', '', 'core', 'super-admin › Digital Team · Requests', '{}', '', 130),
  ('place', 'core-mco-tasks', 'MKC Core › Mambay Co › Admin Projects & Tasks',
   'Mambay Company (MCO): work MK does personally as a hired contractor, and MK''s other ventures outside JTG and Unywebs.',
   'Follow the detail rubric for its size.', '', '', 'core', 'mambay-co › Admin Projects & Tasks', '{}', '', 200),
  ('place', 'core-mco-lightbulb', 'MKC Core › Mambay Co › Lightbulb', 'Ideas for MCO and MK''s ventures.', '', '', '', 'core', 'mambay-co › Lightbulb', '{}', '', 210),
  ('place', 'core-mco-content', 'MKC Core › Mambay Co › Content Strategy', 'Content ideas and plans for MCO.', '', '', '', 'core', 'mambay-co › Content Strategy', '{}', '', 220),
  ('place', 'core-jtg-lightbulb', 'MKC Core › JTG › Lightbulb', 'Ideas for the Jump Tech Group agencies: services, offers, internal development.', '', '', '', 'core', 'jtg › Lightbulb', '{}', '', 300),
  ('place', 'core-jtg-content', 'MKC Core › JTG › Content Strategy', 'Content ideas and plans for JTG.', '', '', '', 'core', 'jtg › Content Strategy', '{}', '', 310),
  ('place', 'core-uny-tasks', 'MKC Core › Unywebs › Admin Tasks & Projects',
   'Unywebs is mostly automated: account data, product registration, advertising the brand.', '', '', '', 'core', 'unywebs › Admin Tasks & Projects', '{}', '', 400),
  ('place', 'core-uny-lightbulb', 'MKC Core › Unywebs › Lightbulb', 'Ideas for Unywebs.', '', '', '', 'core', 'unywebs › Lightbulb', '{}', '', 410),
  ('place', 'core-uny-content', 'MKC Core › Unywebs › Content Strategy', 'Content ideas and plans for Unywebs.', '', '', '', 'core', 'unywebs › Content Strategy', '{}', '', 420),
  -- Activity types (Notion: Understanding Activity Types)
  ('activity', 'add-log', 'Add to · Log · Post · Upload', 'Adding ideas or activity to an existing file, project or task.',
   'Say where it goes (the existing item) and what is added.', 'Add — what → where', 'A', 'dayforge', '', '{dayforge-unscheduled}', 'Add — meeting notes → JTG onboarding doc', 10),
  ('activity', 'add-accounts', 'Add to Accounts', 'Updating the Admin or MKC Clients Dropbox account with new user account data.',
   'Never put the password in the item; say where it is stored.', 'Add to Accounts — tool name', 'A', 'dayforge', '', '{core-super-admin-tasks}', '', 20),
  ('activity', 'apply', 'Apply', 'Completing an application of some sort, usually needing personal information.',
   'Say what the application is for, the deadline, and what documents are needed.', 'Apply — what', 'B', 'dayforge', '', '{core-super-admin-tasks,dayforge-unscheduled}', 'Apply — business credit line', 30),
  ('activity', 'approve', 'Approve', 'Approving content, or a task or project as done.', 'Link to what needs approving.', 'Approve — what', 'A', 'dayforge', '', '{core-requests}', '', 40),
  ('activity', 'consolidate', 'Consolidate', 'Taking concepts from several notes and workspaces and putting them in one place.',
   'List the sources and the one place they should end up.', 'Consolidate — topic', 'varies', 'dayforge', '', '{core-super-admin-systems}', '', 50),
  ('activity', 'contact-support', 'Contact support', 'Contacting a support team by call or email, with the exact details (a screenshot or a Loom video).',
   'Name the company, the problem, and what was tried.', 'Contact support — company re: problem', 'A', 'dayforge', '', '{core-super-admin-tasks,dayforge-unscheduled}', '', 60),
  ('activity', 'create', 'Create · Create draft', 'Creating a project, document or piece of content from an idea or notes. A draft is the first look.',
   'Small and big projects follow the detail rubric.', 'Create — what', 'varies', 'dayforge', '', '{}', 'Create draft — Q1 newsletter', 70),
  ('activity', 'create-proposal', 'Create and send proposal', 'A proposal from the template and what was discussed with the prospect: pricing options, signing link or gateway page, and the follow-up message.',
   'Name the prospect and the engagement.', 'Proposal — client name', 'A', 'dayforge', '', '{core-requests}', '', 80),
  ('activity', 'create-automation', 'Create automation', 'Planning a sequence, then connecting several programs and actions, usually with a tool like Zapier.',
   'Describe the trigger, the steps, and the programs involved.', 'Automation — what it does', 'varies', 'dayforge', '', '{core-requests}', '', 90),
  ('activity', 'create-campaign', 'Create marketing campaign', 'A campaign built from the marketing campaign template (and AI).', 'Follow the detail rubric for a big project.', 'Campaign — name', 'C', 'dayforge', '', '{core-jtg-content,core-mco-content}', '', 100),
  ('activity', 'create-site', 'Create site', 'Creating a website.', 'Follow the detail rubric for a big project.', 'Site — name', 'C', 'dayforge', '', '{core-requests}', '', 110),
  ('activity', 'design', 'Design', 'Designing a creative, such as a flyer or a website.', 'Say the format, size, and where it will be used.', 'Design — what', 'varies', 'dayforge', '', '{core-requests}', 'Design — open house flyer', 120),
  ('activity', 'finish', 'Finish', 'Finishing a project or task already in progress.', 'Link to the existing item and say what is left.', 'Finish — what', 'varies', 'dayforge', '', '{}', '', 130),
  ('activity', 'fix-setup', 'Fix · Setup', 'Technical fixes, or building on a current task or project.', 'Say what is broken or needed, and where.', 'Fix — what', 'varies', 'dayforge', '', '{core-requests}', 'Fix — contact form on the MCO site', 140),
  ('activity', 'follow-up', 'FU · Get update · Send update', 'Following up with a contact, lead, prospect or client.',
   'Name the person and the topic; add a date when it is due.', 'FU — person re: topic', 'A', 'dayforge', '', '{dayforge-unscheduled,core-requests}', 'FU — Jane Doe re: proposal', 150),
  ('activity', 'order-buy', 'Order · Buy', 'Placing an order or buying something.', 'Say what, how many, and from where if it matters.', 'Order — what', 'A', 'dayforge', '', '{dayforge-unscheduled,core-super-admin-tasks}', 'Order — printer ink', 160),
  ('activity', 'remove', 'Remove', 'Removing something.', '', 'Remove — what (from where)', 'A', 'dayforge', '', '{}', '', 170),
  ('activity', 'review-test', 'Review · Test', 'Going over material or work again: to refresh, find what needs improving, or test it.', 'Say what to review and what "good" looks like.', 'Review — what', 'varies', 'dayforge', '', '{}', '', 180),
  -- House rules (Notion: MKC ClickUp Workspace Protocols & Standards; Entity Objectives by Space)
  ('rule', 'rule-dayforge-or-core', 'DayForge or MKC Core?',
   'Only you, personal (MKP), or tied to a day or time: DayForge. It involves a client, the team, money, an entity, or needs tracking or delegating: MKC Core, in that entity''s space.',
   '', '', '', 'dayforge', '', '{}', '', 10),
  ('rule', 'rule-which-space', 'Which space in MKC Core',
   'JTG: agency work in the Jump Tech Group (client work comes first) and the agencies'' internal development. Mambay Co (MCO): work MK does personally as a contractor, and MK''s ventures outside JTG and Unywebs. Super Admin: upper management across entities, such as growth, finances and systems. Unywebs: mostly automated; account data, product registration and brand advertising. MKP, MK''s personal tasks, stay in DayForge.',
   '', '', '', 'dayforge', '', '{}', '', 20),
  ('rule', 'rule-naming', 'Naming',
   'Start with the activity verb: "Verb — what (who)". Keep names, numbers and acronyms exactly as written. 70 characters at most.',
   '', '', '', 'dayforge', '', '{}', 'FU — Jane Doe re: proposal; Order — printer ink', 30),
  ('rule', 'rule-detail', 'How much detail (by size)',
   'A, Acute (under 2 minutes): a clear title is enough. B, Batch (a multi-step task) and C, Complex (needs planning or collaboration): a lean description with Objective, Current situation, Requirements, Steps to completion, Definition of done (Facts, Feelings, Functionality), Potential delays and Benefits.',
   '', '', '', 'dayforge', '', '{}', '', 40),
  ('rule', 'rule-matrix', 'Priority (MKC matrix)',
   'I. Important, not urgent: schedule it (give it a date). II. Important and urgent: do it today. III. Not important, urgent: delegate it (Digital Team · Requests). IV. Neither: archive or drop it.',
   '', '', '', 'dayforge', '', '{}', '', 50),
  ('rule', 'rule-dates', 'Dates',
   'Only add a date the note states or clearly implies ("by Friday", "on the 15th"). Never guess a deadline. "Next week" with no day means that coming Monday.',
   '', '', '', 'dayforge', '', '{}', '', 60),
  ('rule', 'rule-ideas', 'Ideas',
   '"What if" and "idea:" are ideas, not tasks. A business idea goes to that space''s Lightbulb; a personal idea stays a DayForge note labeled Idea.',
   '', '', '', 'dayforge', '', '{}', '', 70),
  ('rule', 'rule-sensitive', 'Never in a task or note',
   'Passwords, card numbers, one-time codes and recovery codes. Say where they are stored instead.',
   '', '', '', 'dayforge', '', '{}', '', 80),
  ('rule', 'rule-daily', 'Sort every day',
   'Sort new notes daily so nothing stays loose: each item goes to its place, and the note is archived once everything in it has a home. Pin a note to keep it exactly as it is.',
   '', '', '', 'dayforge', '', '{}', '', 90)
) as v(kind, key, title, summary, details, title_pattern, size, system, target, places, examples, sort)
where not exists (select 1 from dayforge.playbook p where p.key = v.key);

-- =============================================================================
-- Data API access. Row level security above decides WHICH rows; these grants
-- let signed-in users reach the schema at all. anon gets usage only (every
-- DayForge call needs a signed-in user).
-- =============================================================================
grant usage on schema dayforge to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema dayforge to authenticated, service_role;
alter default privileges in schema dayforge grant select, insert, update, delete on tables to authenticated, service_role;
grant execute on function dayforge.delete_note_label(uuid) to authenticated;

-- Make the schema's tables and functions visible to the app immediately.
notify pgrst, 'reload schema';
