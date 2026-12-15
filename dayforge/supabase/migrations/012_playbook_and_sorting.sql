-- =============================================================================
-- MIGRATION: 012_playbook_and_sorting.sql
-- VERSION: v1 (2026-12-14)
-- PURPOSE: The Playbook (where things go and how to write them up) and
--          "Sort notes" (Gemini turns notes into the right kind of item).
--          - playbook: one shared rulebook for everyone signed in. Three
--            kinds of row: 'place' (a destination: in DayForge, or a space
--            and project in MKC Core), 'activity' (an activity type: what
--            the verb means, its size, its usual places, how to title and
--            detail it) and 'rule' (house rules). People read it in the
--            app; the `dayforge-sort` edge function hands it to Gemini as
--            its instructions, so editing a rule changes how notes are
--            sorted.
--          - playbook_history: every change to the playbook, written by a
--            trigger, so an edit can be looked up and restored.
--          - notes.sorted_at: when a note was last sorted. A note counts as
--            unsorted when it has never been sorted or was edited since.
--          - sort_feedback: what Sort notes suggested and what the person
--            did (accepted, changed, skipped). Recent changes are shown to
--            Gemini so it learns where things really go.
--          - core_queue: items whose place is in MKC Core, kept here until
--            DayForge is connected to MKC Core (step 2), then sent.
--          - The playbook starts filled in from MKC's Notion protocols
--            ("MKC ClickUp Workspace Protocols & Standards", "Understanding
--            Activity Types", "Entity Objectives by Space") and MKC Core's
--            spaces and projects as of 2026-12-14. Seed rows are added only
--            when their key is missing, so re-running never undoes edits.
--
-- RUN THIS ONCE in Supabase Dashboard -> SQL Editor -> New query (project
-- mkp-tools), on top of schema.sql v5. Safe to re-run: every statement is
-- guarded, and there are no drop or revoke statements.
--
-- SECURITY
--   - playbook: everyone signed in can read it; only admins
--     (dayforge.is_admin(), migration 009) can add, change or remove rows.
--     That is enforced here, not only by hiding buttons.
--   - playbook_history: admins can read it; nobody writes it directly (only
--     the trigger, which runs as the table owner).
--   - sort_feedback and core_queue: each person sees only their own rows.
--   - No service_role key is used anywhere.
--   - playbook_log() is a trigger function. Postgres refuses to run a
--     trigger function as an ordinary call, so the default EXECUTE grant
--     that the database advisor points out can't be used through the API.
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

notify pgrst, 'reload schema';
