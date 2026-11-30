-- Metric 4: students with a name, education (college + degree), at least one skill and at least one resume.
select count(*) as value
from public.profiles p
join public.student_profiles sp on sp.profile_id = p.id
where p.role = 'student'
  and nullif(btrim(p.full_name), '') is not null
  and nullif(btrim(sp.college), '') is not null
  and nullif(btrim(sp.degree), '') is not null
  and exists (select 1 from public.student_skills ss where ss.student_id = p.id)
  and exists (select 1 from public.resumes r where r.student_id = p.id);
