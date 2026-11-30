-- StudoJob PROPOSED migration 021: employer analytics (Group 2 item 9, built early, ahead of the plan's gate).
-- NOT applied to any live database. NEEDS migration 014 (private.application_responses). Apply to staging after 009-020.
-- Rollback: supabase/proposed/ROLLBACK_20261129000021_employer_analytics.sql
--
-- 1. job_view_days: ONE NUMBER per listing per India day. Nothing about the visitor is stored (no id, no address, no device).
--    Only the listing's owner and admins can read it. Nobody writes it directly: only record_job_view() does.
-- 2. record_job_view(job): counts a view of a PUBLIC listing; the owner's own views are ignored; at most 5000 per listing per day.
-- 3. my_listing_response_times(): for the caller's OWN listings only, how many applications got a first answer and the
--    median hours until it. Counts only, no student names.

create table public.job_view_days (
  job_id uuid not null references public.jobs (id) on delete cascade,
  day    date not null,
  views  integer not null default 0 check (views between 0 and 5000),
  primary key (job_id, day)
);

alter table public.job_view_days enable row level security;
revoke all on public.job_view_days from anon, authenticated;
grant select on public.job_view_days to authenticated;
create policy job_view_days_select on public.job_view_days for select to authenticated
  using (private.owns_job(job_id) or private.is_admin());

create or replace function public.record_job_view(p_job uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_job is null or not private.job_is_public(p_job) or private.owns_job(p_job) then return; end if;
  insert into public.job_view_days as v (job_id, day, views)
  values (p_job, (now() at time zone 'Asia/Kolkata')::date, 1)
  on conflict (job_id, day) do update set views = least(v.views + 1, 5000);
end $$;
revoke all on function public.record_job_view(uuid) from public;
grant execute on function public.record_job_view(uuid) to anon, authenticated;

create or replace function public.my_listing_response_times()
returns table (job_id uuid, applications bigint, answered bigint, median_hours numeric)
language sql stable security definer set search_path = '' as $$
  select j.id,
         count(a.id),
         count(r.application_id),
         round((percentile_cont(0.5) within group (order by extract(epoch from (r.responded_at - a.applied_at)) / 3600.0))::numeric, 1)
  from public.jobs j
  join public.companies c on c.id = j.company_id and c.owner_id = (select auth.uid())
  left join public.applications a on a.job_id = j.id
  left join private.application_responses r on r.application_id = a.id
  group by j.id
$$;
revoke all on function public.my_listing_response_times() from public;
grant execute on function public.my_listing_response_times() to authenticated;
