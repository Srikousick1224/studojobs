-- Metric 2: active listings = published, not past their deadline, and the company has been approved by a person.
select count(*) as value
from public.jobs j
join public.companies c on c.id = j.company_id
where j.status = 'published'
  and c.verification_status = 'approved'
  and (j.application_deadline is null or j.application_deadline > now());
