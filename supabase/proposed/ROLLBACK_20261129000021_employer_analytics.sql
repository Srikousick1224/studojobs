-- Rollback for 20261129000021_employer_analytics.sql (deletes all view counts; applications and 014's records are not touched).
drop function if exists public.my_listing_response_times();
drop function if exists public.record_job_view(uuid);
drop table if exists public.job_view_days;
