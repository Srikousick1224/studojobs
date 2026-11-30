-- Rollback for 20261129000020_interview_prep.sql (deletes every practice answer and prep tick; interviews are not touched).
drop table if exists public.interview_prep;
drop function if exists private.interview_prep_guard();
