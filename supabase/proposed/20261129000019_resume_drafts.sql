-- StudoJob PROPOSED migration 019: résumé builder drafts (Group 2 item 5, built early, ahead of the plan's gate).
-- NOT applied to any live database. Apply to staging first (after 009-018). Needs nothing else.
-- Rollback: supabase/proposed/ROLLBACK_20261129000019_resume_drafts.sql
--
-- One JSON draft per student (at most 32 KB). The app checks the shape with zod; the database only keeps it small,
-- private and well-formed. Only the owner can read, write or delete it: employers, admins and visitors cannot read it.
-- The PDF is made by the student's own browser ("Save as PDF") and uploaded on Profile like any résumé.

create table public.resume_drafts (
  student_id uuid primary key references public.profiles (id) on delete cascade,
  data       jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 32768),
  updated_at timestamptz not null default now()
);

create trigger resume_drafts_updated_at before update on public.resume_drafts
  for each row execute function public.set_updated_at();

alter table public.resume_drafts enable row level security;
revoke all on public.resume_drafts from anon;

create policy resume_drafts_select on public.resume_drafts for select to authenticated
  using (student_id = (select auth.uid()));
create policy resume_drafts_insert on public.resume_drafts for insert to authenticated
  with check (student_id = (select auth.uid()) and private.user_role() = 'student' and private.is_active_user());
create policy resume_drafts_update on public.resume_drafts for update to authenticated
  using (student_id = (select auth.uid())) with check (student_id = (select auth.uid()) and private.is_active_user());
create policy resume_drafts_delete on public.resume_drafts for delete to authenticated
  using (student_id = (select auth.uid()));
