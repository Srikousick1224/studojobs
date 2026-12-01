-- Rollback for 20261130000027_ai_explanations.sql (deletes every AI consent and the AI log; the app then shows no AI button).
drop function if exists public.admin_ai_uses(integer);
drop function if exists public.my_ai_uses();
drop function if exists public.log_ai_use(uuid, text, jsonb, text, text);
drop table if exists private.ai_logs;
drop table if exists public.ai_consents;
