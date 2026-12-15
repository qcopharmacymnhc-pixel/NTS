-- This index is redundant with the existing unique constraint and is dropped by
-- the final cleanup migration. Kept to mirror the applied Supabase migration history.
create unique index if not exists test_responses_session_question_uidx
  on public.test_responses(session_id,question_id);
