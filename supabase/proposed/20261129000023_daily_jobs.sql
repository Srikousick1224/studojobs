-- StudoJob PROPOSED migration 023: daily background jobs (Group 2 item 11, built early, ahead of the plan's gate).
-- NOT applied to any live database. Apply to staging after 009-022. Works with or without 022.
-- Rollback: supabase/proposed/ROLLBACK_20261129000023_daily_jobs.sql
--
-- private.run_daily_jobs(now) does three things and logs one row:
--   1. closes published or paused listings whose application deadline has passed, and tells the owner (notification job_closed);
--   2. reminds an owner, at most once per listing per 7 days, that students have waited 7+ days (applicants_waiting). Counts only, no names;
--   3. deletes rate-limit counters older than a day (only if migration 022 is there).
-- It runs when an admin presses "Run now" on /admin. The automatic daily schedule needs the pg_cron extension, which is a
-- LIVE DATABASE CHANGE: only with Harish's approval, on staging first. The command is at the end, commented out.

create table private.daily_job_runs (
  id        bigint generated always as identity primary key,
  ran_at    timestamptz not null default now(),
  ran_by    uuid references public.profiles (id) on delete set null,
  closed    integer not null default 0,
  reminders integer not null default 0,
  pruned    integer not null default 0
);
create table private.job_reminders (
  job_id  uuid primary key references public.jobs (id) on delete cascade,
  sent_at timestamptz not null
);
alter table private.daily_job_runs enable row level security;
alter table private.job_reminders enable row level security;
revoke all on private.daily_job_runs, private.job_reminders from public, anon, authenticated;

create or replace function private.run_daily_jobs(p_now timestamptz default now(), p_by uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_closed integer := 0;
  v_reminders integer := 0;
  v_pruned integer := 0;
  r record;
begin
  -- 1. deadline passed: close and tell the owner
  for r in
    update public.jobs j set status = 'closed', closed_at = p_now
    where j.status in ('published', 'paused') and j.application_deadline is not null and j.application_deadline < p_now
    returning j.id, j.title, j.company_id
  loop
    v_closed := v_closed + 1;
    insert into public.notifications (user_id, type, title, body, link)
    select c.owner_id, 'job_closed', 'Listing closed: deadline passed', left(r.title, 150) || ' stopped taking applications.', '/employer/jobs'
    from public.companies c where c.id = r.company_id;
  end loop;

  -- 2. students waiting 7+ days: one reminder per listing per 7 days
  for r in
    select j.id, j.title, c.owner_id, count(*)::integer as waiting
    from public.jobs j
    join public.companies c on c.id = j.company_id
    join public.applications a on a.job_id = j.id and a.status = 'applied' and a.applied_at <= p_now - interval '7 days'
    where j.status = 'published'
      and not exists (select 1 from private.job_reminders m where m.job_id = j.id and m.sent_at > p_now - interval '7 days')
    group by j.id, j.title, c.owner_id
  loop
    v_reminders := v_reminders + 1;
    insert into public.notifications (user_id, type, title, body, link)
    values (r.owner_id, 'applicants_waiting', r.waiting || case when r.waiting = 1 then ' student is' else ' students are' end || ' waiting for an answer',
            left(r.title, 150) || ': they applied 7 or more days ago. A quick “under review” helps.', '/employer/applicants');
    insert into private.job_reminders (job_id, sent_at) values (r.id, p_now)
    on conflict (job_id) do update set sent_at = excluded.sent_at;
  end loop;

  -- 3. old rate-limit counters (migration 022), if it is there
  if to_regprocedure('private.prune_rate_buckets(timestamptz)') is not null then
    execute 'select private.prune_rate_buckets($1)' into v_pruned using p_now;
  end if;

  insert into private.daily_job_runs (ran_at, ran_by, closed, reminders, pruned) values (p_now, p_by, v_closed, v_reminders, coalesce(v_pruned, 0));
  return jsonb_build_object('closed', v_closed, 'reminders', v_reminders, 'pruned', coalesce(v_pruned, 0));
end $$;
revoke all on function private.run_daily_jobs(timestamptz, uuid) from public, anon, authenticated;

-- Admins only. Always "now": nobody can pretend it is another day.
create or replace function public.admin_run_daily_jobs()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return private.run_daily_jobs(now(), (select auth.uid()));
end $$;
revoke all on function public.admin_run_daily_jobs() from public, anon;
grant execute on function public.admin_run_daily_jobs() to authenticated;

create or replace function public.admin_daily_job_runs()
returns table (ran_at timestamptz, by_admin boolean, closed integer, reminders integer, pruned integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return query select d.ran_at, d.ran_by is not null, d.closed, d.reminders, d.pruned from private.daily_job_runs d order by d.ran_at desc limit 20;
end $$;
revoke all on function public.admin_daily_job_runs() from public, anon;
grant execute on function public.admin_daily_job_runs() to authenticated;

-- LIVE CHANGE, NEEDS APPROVAL (staging first): turn on pg_cron in the Supabase dashboard, then run:
-- select cron.schedule('studojob-daily', '30 20 * * *', $$select private.run_daily_jobs()$$);  -- 02:00 India time
