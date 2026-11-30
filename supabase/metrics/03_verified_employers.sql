-- Metric 3: companies a person has approved.
select count(*) as value from public.companies where verification_status = 'approved';
