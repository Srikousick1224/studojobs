-- Rollback for 017: removes the search function only. The app falls back to its old search at once.
-- The fuzzystrmatch extension and the "extensions" schema are left in place on purpose: other things may use them, and an unused extension is harmless.
drop function if exists public.search_jobs(text, text, text, text, boolean, text, integer, integer, integer);
