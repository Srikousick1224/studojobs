-- Rollback for 20261129000025_featured_listings.sql (listings simply stop being featured; the listings themselves stay).
drop function if exists public.admin_featured_jobs();
drop function if exists public.admin_unfeature_job(uuid);
drop function if exists public.admin_feature_job(uuid, integer, text);
drop table if exists public.job_features;
