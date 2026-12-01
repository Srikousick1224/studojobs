-- StudoJob PROPOSED migration 018: saved searches and in-app alerts (Group 2 item 10, built early, ahead of the plan's gate).
-- NOT applied to any live database. Review it, then apply it to staging first (after 009-017). Needs nothing else.
-- Rollback: supabase/proposed/ROLLBACK_20261129000018_saved_searches.sql
--
-- A student saves the filters of a /jobs search. The dashboard shows how many listings were published since the
-- student last opened it ("3 new"). Alerts are in-app only: there is no e-mail sender yet (decision E).
-- Only the owner can read or change a row. Employers, admins and visitors cannot read them.

create table public.saved_searches (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.profiles (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  filters      jsonb not null check (jsonb_typeof(filters) = 'object' and pg_column_size(filters) <= 1024),
  alerts       boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  constraint saved_searches_no_copies unique (student_id, filters)
);
create index saved_searches_student on public.saved_searches (student_id, created_at);

-- At most 10 per student; the owner can never change; only active students can add.
create or replace function private.saved_searches_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.student_id is distinct from old.student_id then raise exception 'the owner of a saved search cannot change' using errcode = '42501'; end if;
    if new.created_at is distinct from old.created_at then new.created_at := old.created_at; end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('saved_searches:' || new.student_id::text));
  if (select count(*) from public.saved_searches s where s.student_id = new.student_id) >= 10 then
    raise exception 'you can save at most 10 searches' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger saved_searches_guard before insert or update on public.saved_searches
  for each row execute function private.saved_searches_guard();

alter table public.saved_searches enable row level security;
revoke all on public.saved_searches from anon;

create policy saved_searches_select on public.saved_searches for select to authenticated
  using (student_id = (select auth.uid()));
create policy saved_searches_insert on public.saved_searches for insert to authenticated
  with check (student_id = (select auth.uid()) and private.user_role() = 'student' and private.is_active_user());
create policy saved_searches_update on public.saved_searches for update to authenticated
  using (student_id = (select auth.uid())) with check (student_id = (select auth.uid()));
create policy saved_searches_delete on public.saved_searches for delete to authenticated
  using (student_id = (select auth.uid()));
