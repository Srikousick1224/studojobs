-- Metric 7: reports a moderator upheld (status 'resolved') in the last 30 days, per 100 listings that were published in that time.
-- A report that is 'dismissed' is NOT counted as upheld.
select
  (select count(*) from public.reports where status = 'resolved' and updated_at >= now() - interval '30 days') as upheld_reports,
  (select count(*) from public.jobs where published_at >= now() - interval '30 days') as listings,
  round(100.0 * (select count(*) from public.reports where status = 'resolved' and updated_at >= now() - interval '30 days')
        / nullif((select count(*) from public.jobs where published_at >= now() - interval '30 days'), 0), 2) as value;
