-- Rollback for PROPOSED migration 014 (admin weekly metrics).
-- WARNING: this deletes the recorded first-response times, the review-cycle times and every saved weekly snapshot.
-- Nothing else is touched: no column of a public table was added or changed by migration 014.
drop function if exists public.admin_metric_history(integer);
drop function if exists public.admin_save_metric_snapshot(text);
drop function if exists public.admin_metrics();
drop trigger if exists applications_track_response on public.applications;
drop trigger if exists jobs_track_review on public.jobs;
drop function if exists private.track_application_response();
drop function if exists private.track_job_review();
drop table if exists private.metric_snapshots;
drop table if exists private.job_review_times;
drop table if exists private.application_responses;
