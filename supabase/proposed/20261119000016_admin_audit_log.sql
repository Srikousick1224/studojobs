-- StudoJob PROPOSED migration 016: a log of what admins do to people's data. Works with or without migrations 009-015.
-- NOT applied to any live database. Rollback: supabase/proposed/ROLLBACK_20261119000016_admin_audit_log.sql
--
-- Why (Big Engineering Plan, section 7, privacy rules): "Admin actions on people's data are logged".
-- An admin account can approve companies, publish or reject listings, resolve reports, suspend accounts, and (through row level security)
-- change other people's rows. If an admin account is ever misused or taken over, this log is how we find out what happened.
--
-- What is recorded, for every write a SIGNED-IN ADMIN makes to one of the tables below:
--   who (the admin's account id), when, the table, the row id, insert/update/delete, the NAMES of the columns that changed, and the
--   before/after value of the state columns status, verification_status, is_suspended and role (these hold no personal data).
--   Nothing else is copied: no names, e-mail addresses, resume text, listing text or messages. The log must not become a second
--   copy of the data it watches.
-- Tables (each one only if it exists in this database): jobs, companies, company_verifications, reports, profiles, student_profiles,
--   applications, interviews, resumes, community_posts, community_comments.
--
-- Rules:
--   - Only the private schema holds the log. Nobody can read or write it through the API; an admin reads it through
--     public.admin_audit_events(), which refuses everybody else.
--   - It is append-only: an UPDATE, DELETE or TRUNCATE raises an error, even for the database owner. (Deliberately purging old rows
--     is possible but has to be done on purpose: set session_replication_role = replica for that one session. See the rollback file.)
--   - The admin's account id has no foreign key, so the record survives if the account is ever removed.
--
-- What this does NOT cover (said plainly, so nobody relies on more than it gives):
--   1. READS. Row level security lets an admin read profiles, applications and resume records. A database cannot trigger on SELECT.
--      Closing that gap means replacing the blanket admin read policies with logged functions: a larger change, recorded as a decision.
--   2. Changes made with no signed-in user (the Supabase SQL editor, the service-role key, migrations, seeds). Those show up in
--      Supabase's own logs, not here. The app never uses the service-role key.
--   3. Two-step login for admins. That is Supabase Auth MFA and is a separate piece of work.

-- 1. The log -------------------------------------------------------------------------------------------------------------
create table if not exists private.admin_audit_log (
  id           bigint      generated always as identity primary key,
  at           timestamptz not null default now(),
  actor_id     uuid        not null,                                   -- no foreign key on purpose: the record outlives the account
  action       text        not null check (action in ('insert', 'update', 'delete')),
  target_table text        not null,
  target_id    text,
  detail       jsonb       not null default '{}'::jsonb
);
create index if not exists admin_audit_log_target_idx on private.admin_audit_log (target_table, target_id);
alter table private.admin_audit_log enable row level security;
revoke all on private.admin_audit_log from public, anon, authenticated;

-- 2. Append-only ---------------------------------------------------------------------------------------------------------
create or replace function private.audit_log_is_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'The audit log can only be added to' using errcode = '42501';
end;
$$;
revoke all on function private.audit_log_is_append_only() from public;

drop trigger if exists admin_audit_log_no_change on private.admin_audit_log;
create trigger admin_audit_log_no_change before update or delete on private.admin_audit_log
  for each row execute function private.audit_log_is_append_only();
drop trigger if exists admin_audit_log_no_truncate on private.admin_audit_log;
create trigger admin_audit_log_no_truncate before truncate on private.admin_audit_log
  for each statement execute function private.audit_log_is_append_only();

-- 3. The recorder ----------------------------------------------------------------------------------------------------------
-- An AFTER trigger, so it sees the row as it really ended up after the other guards (jobs_guard, the 009 guard) have decided.
create or replace function private.audit_admin_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_actor   uuid := (select auth.uid());
  v_old     jsonb;
  v_new     jsonb;
  v_row     jsonb;
  v_changed text[] := '{}';
  v_from    jsonb := '{}'::jsonb;
  v_to      jsonb := '{}'::jsonb;
  k         text;
begin
  -- Only a signed-in admin is recorded. Students, employers, visitors and the database console return here at once.
  if v_actor is null or not private.is_admin() then return null; end if;

  if tg_op = 'INSERT' then
    v_row := to_jsonb(new);
  elsif tg_op = 'DELETE' then
    v_row := to_jsonb(old);
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_row := v_new;
    select coalesce(array_agg(n.key order by n.key), '{}') into v_changed
    from jsonb_each(v_new) n
    where n.key <> 'updated_at' and (v_old -> n.key) is distinct from n.value;
    if cardinality(v_changed) = 0 then return null; end if;           -- nothing but updated_at changed: nothing to record
    -- Values are written down ONLY for these state columns. Every other column is recorded by name, never by value.
    foreach k in array array['status', 'verification_status', 'is_suspended', 'role'] loop
      if k = any (v_changed) then
        v_from := v_from || jsonb_build_object(k, v_old -> k);
        v_to   := v_to   || jsonb_build_object(k, v_new -> k);
      end if;
    end loop;
  end if;

  insert into private.admin_audit_log (actor_id, action, target_table, target_id, detail)
  values (
    v_actor, lower(tg_op), tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'profile_id', v_row ->> 'user_id'),
    jsonb_build_object('changed', to_jsonb(v_changed), 'from', v_from, 'to', v_to)
  );
  return null;
end;
$$;
revoke all on function private.audit_admin_write() from public;

-- 4. Attach it to every people's-data table that exists here -----------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['jobs', 'companies', 'company_verifications', 'reports', 'profiles', 'student_profiles',
                           'applications', 'interviews', 'resumes', 'community_posts', 'community_comments']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_admin_write on public.%I', t);
      execute format('create trigger audit_admin_write after insert or update or delete on public.%I for each row execute function private.audit_admin_write()', t);
    end if;
  end loop;
end;
$$;

-- 5. Reading it (admins only), newest first, 100 at a time; pass the smallest id of the last page as p_before for the next page ------
create or replace function public.admin_audit_events(p_limit integer default 100, p_before bigint default null)
returns table (id bigint, at timestamptz, actor_id uuid, actor_name text, action text, target_table text, target_id text, detail jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ((select auth.uid()) is null or private.is_admin()) then
    raise exception 'Only an admin can read the audit log' using errcode = '42501';
  end if;
  return query
    select l.id, l.at, l.actor_id, nullif(btrim(p.full_name), ''), l.action, l.target_table, l.target_id, l.detail
    from private.admin_audit_log l
    left join public.profiles p on p.id = l.actor_id
    where p_before is null or l.id < p_before
    order by l.id desc
    limit greatest(1, least(coalesce(p_limit, 100), 200));
end;
$$;
revoke all on function public.admin_audit_events(integer, bigint) from public, anon;
grant execute on function public.admin_audit_events(integer, bigint) to authenticated, service_role;
