-- Rollback for 20261129000023_daily_jobs.sql. Listings it closed stay closed; notifications it sent stay.
-- If the pg_cron schedule was turned on, remove it first:  select cron.unschedule('studojob-daily');
drop function if exists public.admin_daily_job_runs();
drop function if exists public.admin_run_daily_jobs();
drop function if exists private.run_daily_jobs(timestamptz, uuid);
drop table if exists private.job_reminders;
drop table if exists private.daily_job_runs;
