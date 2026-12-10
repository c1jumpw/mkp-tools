-- =============================================================================
-- MIGRATION: 011_calendar_connections.sql
-- VERSION: v2 (2026-12-09)
-- HISTORY: v1 first version. v2 policies created only if missing (no drop
--          policy / revoke), the form applied to mkp-tools on 2026-12-09.
-- PURPOSE: Calendar connections (⋮ › Calendar connections).
--          - calendar_connections: other calendars shown in DayForge. Each
--            row holds a private calendar link (e.g. Google Calendar's
--            "Secret address in iCal format"). The `dayforge-ical` edge
--            function reads the row with the signed-in person's own token
--            and fetches the link for the app.
--          - calendar_feeds: one private token per person for the DayForge
--            calendar link that Google Calendar subscribes to.
--          - feed_tasks(token): returns that person's timed tasks for the
--            `dayforge-feed` edge function. It runs as its owner (security
--            definer) so the feed works without a sign-in, but only ever for
--            the one account whose token was given, and only timed tasks.
--
-- RUN THIS ONCE in Supabase Dashboard -> SQL Editor -> New query (project
-- mkp-tools), on top of schema.sql v3. Safe to re-run: every statement is
-- guarded. It targets the `dayforge` schema explicitly.
--
-- SECURITY
--   - Both tables have row level security: each person sees and changes
--     only their own rows. No service_role key is used anywhere.
--   - The calendar link and the feed token are secrets to their owner; they
--     are never shown to anyone else. Resetting the token (the app's "Make a
--     new link") cuts off the old link at once.
--   - feed_tasks has a fixed search_path and returns only display fields.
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

notify pgrst, 'reload schema';
