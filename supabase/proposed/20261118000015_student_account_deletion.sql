-- StudoJob PROPOSED migration 015: a student can delete their own account without asking us (Big Engineering Plan, section 7).
-- NOT applied to any live database. Rollback: supabase/proposed/ROLLBACK_20261118000015_student_account_deletion.sql
-- Independent of 009 and 014: it works with or without them.
--
-- How a deletion works (the app does steps 1 and 3, this migration is step 2):
--   1. The app checks the person again (password, for accounts that have one) and deletes their resume FILES through the Storage API.
--      Files must go through the API: deleting rows from storage.objects with SQL leaves the file itself behind.
--   2. public.delete_my_account() refuses unless the caller is a student and has NO file left in the resumes bucket (so a direct call
--      cannot orphan files), then deletes the auth user. Every table that points at the profile cascades:
--        profile, student profile and skills, resume rows, applications (and their interviews and recorded response times),
--        saved jobs, notifications, reports they sent, community posts, comments, likes, bookmarks and reports, settings.
--      Other people's data is untouched. Replies other people wrote under the student's own posts disappear with those posts.
--   3. The app clears the session and shows a goodbye page.
-- Employers and admins are NOT handled here: an employer's company and listings are linked to other students' applications
-- (jobs.created_by and company_verifications.submitted_by are RESTRICT on purpose), so those accounts are deleted by a person.
--
-- The only record kept is a counter row (when, which role): no id, no name, no e-mail.

create table if not exists private.account_deletions (
  id         bigint      generated always as identity primary key,
  deleted_at timestamptz not null default now(),
  role       text        not null
);
alter table private.account_deletions enable row level security;
revoke all on private.account_deletions from public, anon, authenticated;

create or replace function public.delete_my_account()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  if private.user_role() is distinct from 'student' then
    raise exception 'Only a student account can be deleted here' using errcode = '42501';
  end if;
  if exists (
    select 1 from storage.objects o
    where o.bucket_id = 'resumes' and (storage.foldername(o.name))[1] = v_uid::text
  ) then
    raise exception 'Remove your resume files first' using errcode = 'P0001';
  end if;

  insert into private.account_deletions (role) values ('student');
  delete from auth.users where id = v_uid;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
