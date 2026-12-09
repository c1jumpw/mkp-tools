-- 004_study_lesson_cues.sql — caption cues for Study Buddy lectures (My PD).
--
-- PURPOSE
--   Adds a nullable "cues" column (jsonb) to pdl_study_lectures: the lecture's caption lines
--   with their start times, as [[seconds, "text"], ...]. With them the app can open a lesson
--   at the moment a question's quote is spoken. Lessons without cues keep working.
--
-- NOTES
--   - Re-runnable and additive. Cues are course text, so they stay as private as transcripts:
--     the table keeps RLS on with no policies and is read only by the relay (service key).
--
-- VERSION HISTORY
--   v1  2026-12-08  First version.

alter table public.pdl_study_lectures add column if not exists cues jsonb;

comment on column public.pdl_study_lectures.cues is 'Caption cues [[seconds, text], ...] (Study Buddy relay v16). Private like transcript.';
