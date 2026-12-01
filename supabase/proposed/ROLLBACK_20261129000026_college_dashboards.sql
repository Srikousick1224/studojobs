-- Rollback for 20261129000026_college_dashboards.sql (removes colleges, staff and every student's sharing choice).
drop function if exists public.admin_remove_college_staff(uuid, uuid);
drop function if exists public.admin_add_college_staff(uuid, text);
drop function if exists public.admin_add_college(text, text);
drop function if exists public.college_named_students(uuid);
drop function if exists public.college_summary(uuid);
drop function if exists private.is_college_staff(uuid);
drop table if exists public.college_consents;
drop table if exists public.college_staff;
drop table if exists public.colleges;
