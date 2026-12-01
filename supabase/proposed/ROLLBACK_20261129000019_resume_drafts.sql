-- Rollback for 20261129000019_resume_drafts.sql (deletes every saved résumé draft; uploaded résumé files are not touched).
drop table if exists public.resume_drafts;
