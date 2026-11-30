-- Metric 1 (the one that matters most): share of applications that got a reply within 7 days.
-- "Reply" = the employer moved the status away from 'applied' within 7 days of the application.
-- Only applications made 7-30 days ago are counted, so a brand-new application is not unfairly "unanswered".
-- Applications the student withdrew are left out of both counts: a withdrawal is the student's action, not an employer's answer.
-- APPROXIMATION on a database without migration 014: status_updated_at is the LAST change, so an application answered on day 2
-- and moved again on day 20 is counted as "not replied". After migration 014 the admin page (/admin/metrics) uses the recorded
-- first-response time and is exact.
-- Read-only. Run in the Supabase SQL editor as the project owner, or via psql.
select
  count(*) as applications,
  count(*) filter (where status <> 'applied' and status_updated_at <= applied_at + interval '7 days') as replied,
  round(100.0 * count(*) filter (where status <> 'applied' and status_updated_at <= applied_at + interval '7 days')
        / nullif(count(*), 0), 1) as value
from public.applications
where status <> 'withdrawn'
  and applied_at >= now() - interval '30 days'
  and applied_at <= now() - interval '7 days';
