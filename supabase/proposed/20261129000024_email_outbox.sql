-- StudoJob PROPOSED migration 024: e-mail outbox (Group 1 item 22, plan s.5 Stage 2).
-- NOT applied to any live database. Apply to staging after 009-023. Needs 012 (user_settings) for the "off" switches.
-- Rollback: supabase/proposed/ROLLBACK_20261129000024_email_outbox.sql
--
-- Every new in-app notification is copied into a private outbox as an e-mail, unless the person switched that kind off
-- in Settings. A worker (/api/cron/email) takes a batch and sends it. Real sending waits for decision E (domain + sender);
-- until then the worker's "console" driver only logs a masked line.
-- The app still holds NO service-role key: the worker proves itself with a long random token. The database keeps only the
-- token's SHA-256 hash in private.app_secrets. HARISH sets it himself (see docs/EMAIL.md); nobody else ever sees it.

create table private.app_secrets (
  name       text primary key,
  sha256_hex text not null check (sha256_hex ~ '^[0-9a-f]{64}$')
);
alter table private.app_secrets enable row level security;
revoke all on private.app_secrets from public, anon, authenticated;

create table private.email_outbox (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  notification_id uuid unique references public.notifications (id) on delete set null,
  subject         text not null check (char_length(subject) between 1 and 150),
  body            text not null check (char_length(body) <= 1000),
  link            text check (link is null or link ~ '^/'),
  status          text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  attempts        integer not null default 0 check (attempts between 0 and 10),
  last_error      text check (char_length(last_error) <= 300),
  created_at      timestamptz not null default now(),
  locked_at       timestamptz,
  sent_at         timestamptz
);
create index email_outbox_queue on private.email_outbox (status, created_at);
alter table private.email_outbox enable row level security;
revoke all on private.email_outbox from public, anon, authenticated;

-- Which Settings switch controls which notification (the same rule as src/lib/notifications/categories.ts).
create or replace function private.email_category(p_type text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_type like 'application\_%' then 'applicationUpdates'
    when p_type like 'interview\_%' then 'interviewReminders'
    when p_type like 'community\_%' then 'community'
    when p_type like 'product\_%' then 'product'
    else null end
$$;

create or replace function private.queue_email_for_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_cat text := private.email_category(new.type); v_on boolean := true;
begin
  if v_cat is not null and to_regclass('public.user_settings') is not null then
    execute 'select coalesce((s.data -> ''notifications'' ->> $2)::boolean, true) from public.user_settings s where s.user_id = $1'
      into v_on using new.user_id, v_cat;
    v_on := coalesce(v_on, true);
  end if;
  if v_on and not exists (select 1 from public.profiles p where p.id = new.user_id and p.is_suspended) then
    insert into private.email_outbox (user_id, notification_id, subject, body, link)
    values (new.user_id, new.id, left(new.title, 150), left(coalesce(new.body, ''), 1000), new.link);
  end if;
  return new;
end $$;
create trigger notifications_queue_email after insert on public.notifications
  for each row execute function private.queue_email_for_notification();

create or replace function private.email_worker_ok(p_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_token is not null and char_length(p_token) >= 32 and exists (
    select 1 from private.app_secrets s
    where s.name = 'email_worker' and s.sha256_hex = encode(sha256(convert_to(p_token, 'UTF8')), 'hex'))
$$;

-- The worker takes up to p_limit e-mails. A batch "sending" for more than 10 minutes is taken again (the worker crashed).
create or replace function public.email_claim_batch(p_token text, p_limit integer default 20)
returns table (id bigint, email text, full_name text, subject text, body text, link text)
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.email_worker_ok(p_token) then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  with picked as (
    select o.id from private.email_outbox o
    where (o.status = 'queued' or (o.status = 'sending' and o.locked_at < now() - interval '10 minutes')) and o.attempts < 5
    order by o.created_at
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    for update skip locked
  ), upd as (
    update private.email_outbox o set status = 'sending', locked_at = now(), attempts = o.attempts + 1
    from picked where o.id = picked.id
    returning o.id, o.user_id, o.subject, o.body, o.link
  )
  select upd.id, u.email::text, p.full_name, upd.subject, upd.body, upd.link
  from upd join auth.users u on u.id = upd.user_id join public.profiles p on p.id = upd.user_id;
end $$;

create or replace function public.email_mark(p_token text, p_id bigint, p_ok boolean, p_error text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.email_worker_ok(p_token) then raise exception 'not allowed' using errcode = '42501'; end if;
  update private.email_outbox o set
    status = case when p_ok then 'sent' when o.attempts >= 5 then 'failed' else 'queued' end,
    sent_at = case when p_ok then now() else null end,
    last_error = case when p_ok then null else left(p_error, 300) end,
    locked_at = null
  where o.id = p_id and o.status = 'sending';
end $$;

revoke all on function public.email_claim_batch(text, integer), public.email_mark(text, bigint, boolean, text) from public;
grant execute on function public.email_claim_batch(text, integer), public.email_mark(text, bigint, boolean, text) to anon, authenticated;
revoke all on function private.email_worker_ok(text), private.queue_email_for_notification(), private.email_category(text) from public, anon, authenticated;
