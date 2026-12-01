-- Rollback for 20261129000022_shared_rate_limits.sql. The app falls back to its in-memory limiter by itself.
drop function if exists private.prune_rate_buckets(timestamptz);
drop function if exists public.rate_hit(text, integer, integer);
drop table if exists private.rate_buckets;
