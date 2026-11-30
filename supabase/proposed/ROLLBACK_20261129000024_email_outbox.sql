-- Rollback for 20261129000024_email_outbox.sql (deletes unsent e-mails and the worker token hash; notifications stay).
drop trigger if exists notifications_queue_email on public.notifications;
drop function if exists public.email_mark(text, bigint, boolean, text);
drop function if exists public.email_claim_batch(text, integer);
drop function if exists private.email_worker_ok(text);
drop function if exists private.queue_email_for_notification();
drop function if exists private.email_category(text);
drop table if exists private.email_outbox;
drop table if exists private.app_secrets;
