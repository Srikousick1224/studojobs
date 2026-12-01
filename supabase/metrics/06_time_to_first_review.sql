-- Metric 6 (PROXY, not exact): average hours from a listing being created to being published, for listings published in the last 30 days.
-- Migrations 001-007 do not record when a listing was SUBMITTED for review, so this includes drafting time and overstates the review time.
-- It becomes exact only after migration 009 and a "submitted_at" record exist (see docs/DECISIONS_PENDING.md).
select
  count(*) as listings,
  round(avg(extract(epoch from (published_at - created_at)) / 3600)::numeric, 1) as value
from public.jobs
where published_at is not null
  and published_at >= now() - interval '30 days';
