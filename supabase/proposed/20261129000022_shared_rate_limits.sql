-- StudoJob PROPOSED migration 022: shared rate limits (Group 1 item 21, plan s.5 Stage 2 and s.7).
-- NOT applied to any live database. Apply to staging after 009-021. Needs nothing else.
-- Rollback: supabase/proposed/ROLLBACK_20261129000022_shared_rate_limits.sql
--
-- The app's old limiter counts in the memory of ONE server; on Vercel several run at once. This keeps one counter per
-- (action, signed-in person) in Postgres, so every server sees the same number. Fixed window, like the old limiter.
-- The key always includes the caller's own id, so nobody can fill up (or reset) someone else's counter.
-- The table is in the private schema: the API cannot read or change it. Only rate_hit() touches it.

create table private.rate_buckets (
  key          text primary key,
  window_start timestamptz not null,
  hits         integer not null check (hits >= 0)
);
alter table private.rate_buckets enable row level security;
revoke all on private.rate_buckets from public, anon, authenticated;

create or replace function public.rate_hit(p_name text, p_max integer, p_window_seconds integer)
returns table (ok boolean, retry_after_seconds integer)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := clock_timestamp();
  v_win interval;
  v_row private.rate_buckets;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_name is null or p_name !~ '^[a-z][a-z-]{0,29}$' or p_max is null or p_max not between 1 and 1000
     or p_window_seconds is null or p_window_seconds not between 1 and 86400 then
    raise exception 'bad rate limit' using errcode = '22023';
  end if;
  v_win := make_interval(secs => p_window_seconds);
  insert into private.rate_buckets as b (key, window_start, hits)
  values (p_name || ':' || v_uid::text, v_now, 1)
  on conflict (key) do update set
    window_start = case when b.window_start + v_win <= v_now then v_now else b.window_start end,
    hits         = case when b.window_start + v_win <= v_now then 1 else least(b.hits + 1, 1000000) end
  returning * into v_row;
  if v_row.hits > p_max then
    return query select false, greatest(1, ceil(extract(epoch from (v_row.window_start + v_win - v_now)))::integer);
  else
    return query select true, 0;
  end if;
end $$;
revoke all on function public.rate_hit(text, integer, integer) from public, anon;
grant execute on function public.rate_hit(text, integer, integer) to authenticated;

-- Old counters are useless after a day; the daily job (migration 023) deletes them.
create or replace function private.prune_rate_buckets(p_now timestamptz default now())
returns integer language sql volatile security definer set search_path = '' as $$
  with d as (delete from private.rate_buckets where window_start < p_now - interval '1 day' returning 1) select count(*)::integer from d
$$;
revoke all on function private.prune_rate_buckets(timestamptz) from public, anon, authenticated;
