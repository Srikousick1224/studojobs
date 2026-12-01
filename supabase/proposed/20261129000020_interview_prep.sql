-- StudoJob PROPOSED migration 020: interview preparation notes (Group 2 item 6, built early, ahead of the plan's gate).
-- NOT applied to any live database. Apply to staging first (after 009-019). Needs nothing else.
-- Rollback: supabase/proposed/ROLLBACK_20261129000020_interview_prep.sql
--
-- A student's practice answers ("answer:<question id>") and prep-checklist ticks for one interview ("checklist:<interview id>").
-- Private to the student: the employer who set the interview, admins and visitors cannot read them. At most 200 rows, 8 KB each.

create table public.interview_prep (
  student_id uuid not null references public.profiles (id) on delete cascade,
  key        text not null check (key ~ '^(answer:[a-z0-9-]{1,40}|checklist:[0-9a-f-]{36})$'),
  data       jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 8192),
  updated_at timestamptz not null default now(),
  primary key (student_id, key)
);

create or replace function private.interview_prep_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.student_id is distinct from old.student_id or new.key is distinct from old.key then
      raise exception 'the owner and key of a prep note cannot change' using errcode = '42501';
    end if;
    new.updated_at := now();
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('interview_prep:' || new.student_id::text));
  if (select count(*) from public.interview_prep p where p.student_id = new.student_id) >= 200 then
    raise exception 'at most 200 prep notes' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger interview_prep_guard before insert or update on public.interview_prep
  for each row execute function private.interview_prep_guard();

alter table public.interview_prep enable row level security;
revoke all on public.interview_prep from anon;

create policy interview_prep_select on public.interview_prep for select to authenticated
  using (student_id = (select auth.uid()));
create policy interview_prep_insert on public.interview_prep for insert to authenticated
  with check (student_id = (select auth.uid()) and private.user_role() = 'student' and private.is_active_user());
create policy interview_prep_update on public.interview_prep for update to authenticated
  using (student_id = (select auth.uid())) with check (student_id = (select auth.uid()));
create policy interview_prep_delete on public.interview_prep for delete to authenticated
  using (student_id = (select auth.uid()));
