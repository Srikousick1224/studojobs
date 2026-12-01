-- Rollback for 20261129000018_saved_searches.sql (deletes every saved search).
drop table if exists public.saved_searches;
drop function if exists private.saved_searches_guard();
