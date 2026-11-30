-- StudoJob PROPOSED migration 027: AI match explanations (Group 2 item 4, built early, ahead of the plan's gate).
-- NOT applied to any live database. Apply to staging after 009-026. Needs nothing else.
-- Rollback: supabase/proposed/ROLLBACK_20261130000027_ai_explanations.sql
--
-- The plan's AI rules, enforced here as well as in the app:
--  * consent first: a student must say yes (ai_consents) before any AI call; they can take it back at any time;
--  * log what the AI saw and said: every call is written to private.ai_logs (input, output, model, outcome);
--  * the student can see their own log (my_ai_uses); admins can audit (admin_ai_uses); nobody else can read it;
--  * nothing personal is sent: the app sends listing text + skill names + city only. The log stores exactly that input.
--  * at most 20 logged uses per student per India day (the app's own limit is lower).

create table public.ai_consents (
  student_id uuid primary key references public.profiles (id) on delete cascade,
  given_at   timestamptz not null default now()
);
alter table public.ai_consents enable row level security;
revoke all on public.ai_consents from anon;
create policy ai_consents_select on public.ai_consents for select to authenticated using (student_id = (select auth.uid()));
create policy ai_consents_insert on public.ai_consents for insert to authenticated
  with check (student_id = (select auth.uid()) and private.user_role() = 'student' and private.is_active_user());
create policy ai_consents_delete on public.ai_consents for delete to authenticated using (student_id = (select auth.uid()));
-- No update policy: consent is given (insert) or taken back (delete).

create table private.ai_logs (
  id         bigint generated always as identity primary key,
  student_id uuid not null references public.profiles (id) on delete cascade,
  job_id     uuid references public.jobs (id) on delete set null,
  feature    text not null default 'match_explanation' check (feature in ('match_explanation')),
  model      text not null check (char_length(model) between 1 and 60),
  input      jsonb not null check (jsonb_typeof(input) = 'object' and pg_column_size(input) <= 4096),
  output     text check (char_length(output) <= 2000),
  outcome    text not null check (outcome in ('ok', 'refused', 'error')),
  created_at timestamptz not null default now()
);
create index ai_logs_student_day on private.ai_logs (student_id, created_at);
alter table private.ai_logs enable row level security;
revoke all on private.ai_logs from public, anon, authenticated;

create or replace function public.log_ai_use(p_job uuid, p_model text, p_input jsonb, p_output text, p_outcome text)
returns bigint language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_id bigint;
begin
  if v_uid is null or private.user_role() is distinct from 'student' or not private.is_active_user() then
    raise exception 'students only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ai_consents c where c.student_id = v_uid) then
    raise exception 'no consent for AI' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('ai_logs:' || v_uid::text));
  if (select count(*) from private.ai_logs l where l.student_id = v_uid
        and (l.created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date) >= 20 then
    raise exception 'daily AI limit reached' using errcode = 'P0001';
  end if;
  insert into private.ai_logs (student_id, job_id, model, input, output, outcome)
  values (v_uid, p_job, p_model, p_input, left(p_output, 2000), p_outcome) returning id into v_id;
  return v_id;
end $$;

create or replace function public.my_ai_uses()
returns table (created_at timestamptz, job_id uuid, model text, input jsonb, output text, outcome text)
language sql stable security definer set search_path = '' as $$
  select l.created_at, l.job_id, l.model, l.input, l.output, l.outcome from private.ai_logs l
  where l.student_id = (select auth.uid()) order by l.created_at desc limit 200
$$;

create or replace function public.admin_ai_uses(p_limit integer default 100)
returns table (created_at timestamptz, student_id uuid, job_id uuid, model text, input jsonb, output text, outcome text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return query select l.created_at, l.student_id, l.job_id, l.model, l.input, l.output, l.outcome from private.ai_logs l
  order by l.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 500);
end $$;

revoke all on function public.log_ai_use(uuid, text, jsonb, text, text), public.my_ai_uses(), public.admin_ai_uses(integer) from public, anon;
grant execute on function public.log_ai_use(uuid, text, jsonb, text, text), public.my_ai_uses(), public.admin_ai_uses(integer) to authenticated;
