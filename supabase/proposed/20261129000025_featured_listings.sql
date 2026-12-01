-- StudoJob PROPOSED migration 025: featured listings (Group 2 item 16, built early, ahead of the plan's gate).
-- NOT applied to any live database. Apply to staging after 009-024. Needs nothing else.
-- Rollback: supabase/proposed/ROLLBACK_20261129000025_featured_listings.sql
--
-- An ADMIN marks a published listing as featured for 1-60 days (for example after the employer paid an invoice offline).
-- Online payment needs decision P and a payment-provider account: not built. Students never pay (plan rule).
-- Anyone can see which listings are featured right now (it is shown publicly, labelled "Featured"). Only admins can change it.

create table public.job_features (
  job_id         uuid primary key references public.jobs (id) on delete cascade,
  featured_until timestamptz not null,
  note           text check (char_length(note) <= 200),
  set_by         uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index job_features_until on public.job_features (featured_until);

alter table public.job_features enable row level security;
revoke all on public.job_features from anon, authenticated;
grant select (job_id, featured_until) on public.job_features to anon, authenticated;
create policy job_features_public on public.job_features for select to anon, authenticated
  using (featured_until > now() and private.job_is_public(job_id));
-- The note, who set it and when are NOT readable through the table at all (only the two columns above are granted).
-- Admins read them through admin_featured_jobs().
create or replace function public.admin_featured_jobs()
returns table (job_id uuid, title text, featured_until timestamptz, note text, active boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return query select f.job_id, j.title, f.featured_until, f.note, (f.featured_until > now() and private.job_is_public(f.job_id))
  from public.job_features f join public.jobs j on j.id = f.job_id order by f.featured_until desc;
end $$;

create or replace function public.admin_feature_job(p_job uuid, p_days integer, p_note text default null)
returns timestamptz language plpgsql volatile security definer set search_path = '' as $$
declare v_until timestamptz;
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_days is null or p_days not between 1 and 60 then raise exception 'feature for 1 to 60 days' using errcode = '22023'; end if;
  if not private.job_is_public(p_job) then raise exception 'only a published, open listing can be featured' using errcode = '22023'; end if;
  v_until := now() + make_interval(days => p_days);
  insert into public.job_features (job_id, featured_until, note, set_by) values (p_job, v_until, left(nullif(btrim(p_note), ''), 200), (select auth.uid()))
  on conflict (job_id) do update set featured_until = excluded.featured_until, note = excluded.note, set_by = excluded.set_by, created_at = now();
  return v_until;
end $$;

create or replace function public.admin_unfeature_job(p_job uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  delete from public.job_features where job_id = p_job;
end $$;

revoke all on function public.admin_feature_job(uuid, integer, text), public.admin_unfeature_job(uuid), public.admin_featured_jobs() from public, anon;
grant execute on function public.admin_feature_job(uuid, integer, text), public.admin_unfeature_job(uuid), public.admin_featured_jobs() to authenticated;
