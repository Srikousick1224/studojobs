-- StudoJob PROPOSED migration 014: exact weekly numbers for admins. Works with or without migration 009.
-- NOT applied to any live database. Rollback: supabase/proposed/ROLLBACK_20261117000014_admin_weekly_metrics.sql
--
-- Why (Big Engineering Plan, section 9): seven numbers are read every week. Two of them cannot be exact from the columns we have today.
--   Metric 1, "replied within 7 days": applications.status_updated_at is the LAST change. An application answered on day 2 and
--     moved again on day 20 looks unanswered, and a student's own withdrawal looks like an answer from the employer.
--   Metric 6, "time to first review": nothing records when a listing was submitted for review.
-- This migration records those two moments in the private schema (the API does not expose it) and adds admin-only functions that
-- return COUNTS AND AVERAGES ONLY: no names, no e-mail addresses, no resumes.
--
-- Definitions used by public.admin_metrics() (they match supabase/metrics/*.sql, except where the file says "approximation"):
--   1  Replied: applications made 7-30 days ago, where an employer (not the student) first moved the status within 7 days of applying.
--      An application the student withdrew BEFORE any answer is left out of both counts (the employer had no fair chance).
--   2  Active listings: published, deadline not passed, and the company has been approved by a person.
--   3  Verified employers: companies a person has approved.
--   4  Complete student profiles: name, college and degree, at least one skill and at least one resume.
--   5  Applications per live listing: applications in the last 30 days to the listings counted in metric 2, divided by those listings.
--   6  Time to review: average hours from "submitted for review" to "a moderator published or rejected it", decisions of the last 30 days.
--      A listing the employer withdrew or published itself (company already verified) is NOT a review and is not counted.
--   7  Upheld reports per 100 listings: reports a moderator resolved in the last 30 days, per 100 listings published in the last 30 days.

-- 1. First response to an application --------------------------------------------------------------------------------
-- One row per application, written once, by a trigger, the first time someone other than the student moves it on.
create table if not exists private.application_responses (
  application_id uuid        primary key references public.applications (id) on delete cascade,
  responded_at   timestamptz not null default now()
);
alter table private.application_responses enable row level security;
revoke all on private.application_responses from public, anon, authenticated;

-- 2. Review cycles of a listing --------------------------------------------------------------------------------------
-- A cycle opens when a listing enters 'pending_review' and closes when it leaves. A listing edited and sent back for review opens a new cycle.
create table if not exists private.job_review_times (
  id           bigint      generated always as identity primary key,
  job_id       uuid        not null references public.jobs (id) on delete cascade,
  submitted_at timestamptz not null default now(),
  decided_at   timestamptz,
  decision     text        check (decision in ('published', 'rejected', 'withdrawn', 'self_published'))
);
create unique index if not exists job_review_times_one_open_cycle on private.job_review_times (job_id) where decided_at is null;
create index if not exists job_review_times_decided_idx on private.job_review_times (decided_at) where decided_at is not null;
alter table private.job_review_times enable row level security;
revoke all on private.job_review_times from public, anon, authenticated;

-- 3. Saved weekly numbers ("the weekly note") ------------------------------------------------------------------------
-- One row per day an admin pressed "Save this week's numbers". Lets the admin page show the direction over several weeks.
create table if not exists private.metric_snapshots (
  taken_on date        primary key,
  taken_at timestamptz not null default now(),
  taken_by uuid        references public.profiles (id) on delete set null,
  numbers  jsonb       not null,
  note     text        check (char_length(note) <= 2000)
);
alter table private.metric_snapshots enable row level security;
revoke all on private.metric_snapshots from public, anon, authenticated;

-- 4. Triggers that write the two records ----------------------------------------------------------------------------
create or replace function private.track_application_response()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- A student's own withdrawal is not an answer, and neither is moving an application back to 'applied'.
  if new.status in ('applied', 'withdrawn') then return null; end if;
  if (select auth.uid()) is not null and (select auth.uid()) = new.student_id then return null; end if;
  insert into private.application_responses (application_id) values (new.id) on conflict do nothing;
  return null;
end;
$$;
revoke all on function private.track_application_response() from public;

drop trigger if exists applications_track_response on public.applications;
create trigger applications_track_response after update of status on public.applications
  for each row when (old.status is distinct from new.status) execute function private.track_application_response();

create or replace function private.track_job_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_priv boolean := (select auth.uid()) is null or private.is_admin();
begin
  if new.status = 'pending_review' and (tg_op = 'INSERT' or old.status is distinct from 'pending_review') then
    insert into private.job_review_times (job_id) values (new.id) on conflict do nothing;
  elsif tg_op = 'UPDATE' and old.status = 'pending_review' and new.status is distinct from 'pending_review' then
    update private.job_review_times t
       set decided_at = now(),
           decision = case when v_priv and new.status in ('published', 'rejected') then new.status::text
                           when new.status = 'published' then 'self_published'
                           else 'withdrawn' end
     where t.job_id = new.id and t.decided_at is null;
  end if;
  return null;
end;
$$;
revoke all on function private.track_job_review() from public;

-- AFTER trigger: it sees the final status, after jobs_guard (and the 009 guard) have decided what the status really becomes.
drop trigger if exists jobs_track_review on public.jobs;
create trigger jobs_track_review after insert or update of status on public.jobs
  for each row execute function private.track_job_review();

-- 5. Backfill (best effort, and honest about it) ---------------------------------------------------------------------
-- Listings waiting right now: the last update is the best known "submitted" time.
insert into private.job_review_times (job_id, submitted_at)
select j.id, j.updated_at from public.jobs j where j.status = 'pending_review'
on conflict do nothing;
-- Applications already answered: the last change is the latest possible first answer, so this can only UNDERSTATE how fast
-- employers replied. Withdrawn applications get no row (we cannot know whether they were answered first).
insert into private.application_responses (application_id, responded_at)
select a.id, a.status_updated_at from public.applications a where a.status not in ('applied', 'withdrawn')
on conflict do nothing;

-- 6. The numbers ----------------------------------------------------------------------------------------------------
create or replace function public.admin_metrics()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  m1 record; m2 record; m3 int; m4 int; m5 record; m6 record; w6 record; wc record; m7 record;
begin
  if not (v_uid is null or private.is_admin()) then
    raise exception 'Only an admin can read the metrics' using errcode = '42501';
  end if;

  select count(*)::int as applications,
         count(*) filter (where r.responded_at <= a.applied_at + interval '7 days')::int as replied
    into m1
  from public.applications a
  left join private.application_responses r on r.application_id = a.id
  where a.applied_at >= now() - interval '30 days'
    and a.applied_at <= now() - interval '7 days'
    and not (a.status = 'withdrawn' and r.application_id is null);

  select count(*) filter (where c.verification_status = 'approved')::int as verified,
         count(*) filter (where c.verification_status is distinct from 'approved')::int as unverified
    into m2
  from public.jobs j join public.companies c on c.id = j.company_id
  where j.status = 'published' and (j.application_deadline is null or j.application_deadline > now());

  select count(*)::int into m3 from public.companies where verification_status = 'approved';

  select count(*)::int into m4
  from public.profiles p
  join public.student_profiles sp on sp.profile_id = p.id
  where p.role = 'student'
    and nullif(btrim(p.full_name), '') is not null
    and nullif(btrim(sp.college), '') is not null
    and nullif(btrim(sp.degree), '') is not null
    and exists (select 1 from public.student_skills ss where ss.student_id = p.id)
    and exists (select 1 from public.resumes r where r.student_id = p.id);

  select count(*)::int as applications into m5
  from public.applications a
  join public.jobs j on j.id = a.job_id
  join public.companies c on c.id = j.company_id
  where a.applied_at >= now() - interval '30 days'
    and j.status = 'published' and (j.application_deadline is null or j.application_deadline > now())
    and c.verification_status = 'approved';

  select count(*)::int as reviews,
         round(avg(extract(epoch from (t.decided_at - t.submitted_at)) / 3600)::numeric, 1) as hours
    into m6
  from private.job_review_times t
  where t.decision in ('published', 'rejected') and t.decided_at >= now() - interval '30 days';

  select count(*)::int as waiting,
         round(max(extract(epoch from (now() - t.submitted_at)) / 3600)::numeric, 1) as oldest_hours
    into w6
  from private.job_review_times t where t.decided_at is null;

  select count(*)::int as waiting,
         round(max(extract(epoch from (now() - v.created_at)) / 86400)::numeric, 1) as oldest_days
    into wc
  from public.company_verifications v where v.status = 'pending';

  select (select count(*) from public.reports where status = 'resolved' and updated_at >= now() - interval '30 days')::int as upheld,
         (select count(*) from public.jobs where published_at >= now() - interval '30 days')::int as listings
    into m7;

  return jsonb_build_object(
    'generated_at', now(),
    'm1', jsonb_build_object('applications', m1.applications, 'replied', m1.replied,
            'value', round(100.0 * m1.replied / nullif(m1.applications, 0), 1)),
    'm2', jsonb_build_object('value', m2.verified, 'live_from_unverified_companies', m2.unverified),
    'm3', jsonb_build_object('value', m3),
    'm4', jsonb_build_object('value', m4),
    'm5', jsonb_build_object('applications', m5.applications, 'active_listings', m2.verified,
            'value', round(m5.applications::numeric / nullif(m2.verified, 0), 1)),
    'm6', jsonb_build_object('reviews', m6.reviews, 'value', m6.hours,
            'waiting_now', w6.waiting, 'oldest_waiting_hours', w6.oldest_hours),
    'm7', jsonb_build_object('upheld_reports', m7.upheld, 'listings', m7.listings,
            'value', round(100.0 * m7.upheld / nullif(m7.listings, 0), 2)),
    'companies_waiting', jsonb_build_object('count', wc.waiting, 'oldest_days', wc.oldest_days)
  );
end;
$$;
revoke all on function public.admin_metrics() from public, anon;
grant execute on function public.admin_metrics() to authenticated, service_role;

-- 7. Save this week's numbers (one row per day; saving again the same day replaces the numbers) ---------------------
create or replace function public.admin_save_metric_snapshot(p_note text default null)
returns date
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_day date := (now() at time zone 'utc')::date;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not (v_uid is null or private.is_admin()) then
    raise exception 'Only an admin can save the metrics' using errcode = '42501';
  end if;
  insert into private.metric_snapshots (taken_on, taken_by, numbers, note)
  values (v_day, v_uid, public.admin_metrics(), v_note)
  on conflict (taken_on) do update
    set taken_at = now(),
        taken_by = excluded.taken_by,
        numbers  = excluded.numbers,
        note     = coalesce(excluded.note, private.metric_snapshots.note);
  return v_day;
end;
$$;
revoke all on function public.admin_save_metric_snapshot(text) from public, anon;
grant execute on function public.admin_save_metric_snapshot(text) to authenticated, service_role;

-- 8. Saved numbers, newest first ---------------------------------------------------------------------------------------
create or replace function public.admin_metric_history(p_limit integer default 8)
returns table (taken_on date, taken_at timestamptz, numbers jsonb, note text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ((select auth.uid()) is null or private.is_admin()) then
    raise exception 'Only an admin can read the metrics' using errcode = '42501';
  end if;
  return query
    select s.taken_on, s.taken_at, s.numbers, s.note
    from private.metric_snapshots s
    order by s.taken_on desc
    limit greatest(1, least(coalesce(p_limit, 8), 52));
end;
$$;
revoke all on function public.admin_metric_history(integer) from public, anon;
grant execute on function public.admin_metric_history(integer) to authenticated, service_role;
