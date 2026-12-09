-- =============================================================================
-- MIGRATION: 010_keep_notes.sql
-- VERSION: v1 (2026-12-09)
-- PURPOSE: The Keep-style Notes screen.
--          - notes.title: a note's title, separate from its text (content).
--            NULL on notes written before this, whose first line is their
--            title until they're next edited (src/lib/noteFields.js).
--          - notes.archived: hidden from Notes, listed under Archive.
--          - notes.trashed_at: in Trash since this time; the app deletes
--            these for good after 7 days.
--
-- RUN THIS ONCE in Supabase Dashboard -> SQL Editor -> New query (project
-- mkp-tools), on top of schema.sql v2. Safe to re-run: every statement is
-- guarded. It targets the `dayforge` schema explicitly.
--
-- ASSUMPTIONS / EDGE CASES
--   - Existing rows: title NULL, archived false, trashed_at NULL, so nothing
--     changes for them until they're edited, archived or deleted.
--   - Row level security is unchanged: the existing "own notes" policy
--     already covers the new columns.
--   - The permanent delete after 7 days is done by the app when Notes loads
--     (one person's notes, small numbers). TODO: a scheduled database job if
--     notes ever need purging while nobody opens the app.
-- =============================================================================

alter table dayforge.notes add column if not exists title text;
alter table dayforge.notes add column if not exists archived boolean not null default false;
alter table dayforge.notes add column if not exists trashed_at timestamptz;

-- Trash view and the 7-day clean-up look notes up by when they were trashed.
create index if not exists notes_user_trashed_idx
  on dayforge.notes (user_id, trashed_at)
  where trashed_at is not null;

-- Let the Data API see the new columns straight away.
notify pgrst, 'reload schema';
