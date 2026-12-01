-- StudoJob PROPOSED migration 026: college placement dashboards (Group 2 item 15, built early, ahead of the plan's gate).
-- NOT applied to any live database. Apply to staging after 009-025. Needs nothing else.
-- Rollback: supabase/proposed/ROLLBACK_20261129000026_college_dashboards.sql
--
-- Consent first:
--  * A student CHOOSES to share their progress with one college (college_consents). Without that row the college sees nothing.
--  * The college sees COUNTS for consenting students; a student's NAME only if they also ticked "show my name".
--  * Never shown to a college: résumés, cover notes, which companies, messages, contact details.
--  * Placement-office staff are added by a StudoJob admin (after checking they really work there). No new account type:
--    staff use a normal account; being in college_staff is what opens /college.

create table public.colleges (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 3 and 150),
  city       text not null check (char_length(btrim(city)) between 2 and 80),
  created_at timestamptz not null default now(),
  constraint colleges_unique_name unique (name, city)
);
create table public.college_staff (
  college_id uuid not null references public.colleges (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  added_by   uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (college_id, user_id)
);
create table public.college_consents (
  student_id  uuid primary key references public.profiles (id) on delete cascade,
  college_id  uuid not null references public.colleges (id) on delete cascade,
  share_name  boolean not null default false,
  created_at  timestamptz not null default now()
);
create index college_consents_college on public.college_consents (college_id);

alter table public.colleges enable row level security;
alter table public.college_staff enable row level security;
alter table public.college_consents enable row level security;
revoke all on public.colleges, public.college_staff, public.college_consents from anon;
revoke insert, update, delete on public.colleges, public.college_staff from authenticated;
grant select on public.colleges to anon;

create policy colleges_read on public.colleges for select to anon, authenticated using (true);
create policy college_staff_read on public.college_staff for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());

create policy college_consents_select on public.college_consents for select to authenticated using (student_id = (select auth.uid()));
create policy college_consents_insert on public.college_consents for insert to authenticated
  with check (student_id = (select auth.uid()) and private.user_role() = 'student' and private.is_active_user());
create policy college_consents_update on public.college_consents for update to authenticated
  using (student_id = (select auth.uid())) with check (student_id = (select auth.uid()) and private.is_active_user());
create policy college_consents_delete on public.college_consents for delete to authenticated using (student_id = (select auth.uid()));

create or replace function private.is_college_staff(p_college uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.college_staff s join public.profiles p on p.id = s.user_id
                 where s.college_id = p_college and s.user_id = (select auth.uid()) and not p.is_suspended)
$$;

-- Counts for consenting students only.
create or replace function public.college_summary(p_college uuid)
returns table (students integer, applied_students integer, applications integer, interviews integer, selected integer, active_30_days integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_college_staff(p_college) or private.is_admin()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  with s as (select c.student_id from public.college_consents c join public.profiles p on p.id = c.student_id where c.college_id = p_college and p.role = 'student'),
       a as (select a.* from public.applications a join s on s.student_id = a.student_id)
  select (select count(*) from s)::integer,
         (select count(distinct a.student_id) from a)::integer,
         (select count(*) from a)::integer,
         (select count(*) from public.interviews i join a on a.id = i.application_id where i.status <> 'cancelled')::integer,
         (select count(*) from a where a.status = 'selected')::integer,
         (select count(distinct a.student_id) from a where a.applied_at > now() - interval '30 days')::integer;
end $$;

-- One line per student who ALSO agreed to show their name. Numbers only; no companies, no résumés.
create or replace function public.college_named_students(p_college uuid)
returns table (full_name text, graduation_year smallint, applications integer, interviews integer, selected integer, last_applied timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_college_staff(p_college) or private.is_admin()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  select p.full_name, sp.graduation_year,
         (select count(*) from public.applications a where a.student_id = c.student_id)::integer,
         (select count(*) from public.interviews i join public.applications a on a.id = i.application_id where a.student_id = c.student_id and i.status <> 'cancelled')::integer,
         (select count(*) from public.applications a where a.student_id = c.student_id and a.status = 'selected')::integer,
         (select max(a.applied_at) from public.applications a where a.student_id = c.student_id)
  from public.college_consents c
  join public.profiles p on p.id = c.student_id and p.role = 'student'
  left join public.student_profiles sp on sp.profile_id = c.student_id
  where c.college_id = p_college and c.share_name
  order by p.full_name;
end $$;

create or replace function public.admin_add_college(p_name text, p_city text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  insert into public.colleges (name, city) values (btrim(p_name), btrim(p_city)) returning id into v_id;
  return v_id;
end $$;

-- Adds a placement officer by the e-mail of their existing StudoJob account. Returns false when no such account exists.
create or replace function public.admin_add_college_staff(p_college uuid, p_email text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;
  if v_user is null then return false; end if;
  insert into public.college_staff (college_id, user_id, added_by) values (p_college, v_user, (select auth.uid())) on conflict do nothing;
  return true;
end $$;

create or replace function public.admin_remove_college_staff(p_college uuid, p_user uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  delete from public.college_staff where college_id = p_college and user_id = p_user;
end $$;

revoke all on function public.college_summary(uuid), public.college_named_students(uuid), public.admin_add_college(text, text),
  public.admin_add_college_staff(uuid, text), public.admin_remove_college_staff(uuid, uuid) from public, anon;
grant execute on function public.college_summary(uuid), public.college_named_students(uuid), public.admin_add_college(text, text),
  public.admin_add_college_staff(uuid, text), public.admin_remove_college_staff(uuid, uuid) to authenticated;
revoke all on function private.is_college_staff(uuid) from public, anon, authenticated;
