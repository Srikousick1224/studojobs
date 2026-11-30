-- Metric 5: applications made in the last 30 days to the active listings of metric 2, divided by those listings.
with live as (
  select j.id
  from public.jobs j
  join public.companies c on c.id = j.company_id
  where j.status = 'published'
    and c.verification_status = 'approved'
    and (j.application_deadline is null or j.application_deadline > now())
)
select
  (select count(*) from public.applications a where a.applied_at >= now() - interval '30 days' and a.job_id in (select id from live)) as applications,
  (select count(*) from live) as active_listings,
  round((select count(*) from public.applications a where a.applied_at >= now() - interval '30 days' and a.job_id in (select id from live))::numeric
        / nullif((select count(*) from live), 0), 1) as value;
