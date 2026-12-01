/**
 * Shared rate limits (022), daily jobs (023) and the e-mail outbox (024). Local PGlite only, never a real project.
 * Run: npm run test:ops-db. Two suites: the three with 012, and after 009-021. QUICK=1 runs only the first.
 */
import { createHash } from "node:crypto";
import { makeDb, proposedFile, read, rollbackFile, runner } from "./pglite-helpers.mjs";

const ALL = [/000009_/, /000010_/, /000011_/, /000012_/, /000013_/, /000014_/, /000015_/, /000016_/, /000017_/, /000018_/, /000019_/, /000020_/, /000021_/];
const TOKEN = "t".repeat(48); // a fake worker token (long enough, low entropy, never real)
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");

async function suite(label, before) {
  console.log(`\n=========== ${label} ===========`);
  const db = await makeDb([...before, /000022_/, /000023_/, /000024_/]);
  const t = runner(db);
  const { check, op, as, user, admin, aged } = t;
  const adm = await admin(), emp = await user("employer", "Emp"), s1 = await user("student", "Asha"), s2 = await user("student", "Ravi");

  // ---------- 022 shared rate limits ----------
  const hit = (uid, name = "apply", max = 3, win = 3600) => as(uid, "select ok, retry_after_seconds r from public.rate_hit($1,$2,$3)", [name, max, win]);
  const okSeq = [];
  for (let i = 0; i < 4; i++) okSeq.push((await hit(s1)).rows?.[0]);
  check("022: 3 tries allowed, the 4th refused with a wait time", okSeq.slice(0, 3).every((r) => r?.ok === true) && okSeq[3]?.ok === false && okSeq[3]?.r > 0, JSON.stringify(okSeq));
  check("022: each person has their own counter", (await hit(s2)).rows?.[0]?.ok === true);
  check("022: each action has its own counter", (await hit(s1, "report")).rows?.[0]?.ok === true);
  check("022: a visitor cannot call it", !!(await hit(null)).error);
  for (const [n, m, w] of [["Bad Name", 3, 60], ["apply", 0, 60], ["apply", 3, 0], ["apply", 3, 90000], ["x".repeat(31), 3, 60]]) {
    check(`022: bad arguments refused (${String(n).slice(0, 10)}, ${m}, ${w})`, !!(await hit(s1, n, m, w)).error);
  }
  check("022: nobody can read the counters", !!(await as(s1, "select * from private.rate_buckets")).error);
  await op("update private.rate_buckets set window_start = now() - interval '2 hours' where key like 'apply:%'");
  check("022: a new window starts after the old one ends", (await hit(s1)).rows?.[0]?.ok === true);
  const again = []; for (let i = 0; i < 3; i++) again.push((await hit(s1)).rows?.[0]?.ok);
  check("022: ...and the new window limits again (3 more tries, the 4th of the window refused)", again[0] === true && again[1] === true && again[2] === false, JSON.stringify(again));
  await op("update private.rate_buckets set window_start = now() - interval '3 days' where key like 'report:%'");

  // ---------- fixtures for 023 ----------
  const co = (await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,'Emp Co','emp-co','approved') returning id", [emp]))[0].id;
  const job = (title, status, deadline) => aged(async () => (await op(
    `insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status,published_at,application_deadline)
     values ($1,$2,$3,'A real beginner friendly role with clear duties.','internship','remote','full_time','internship','Bengaluru',false,$4::public.job_status,
     case when $4::public.job_status in ('published','paused') then now() - interval '20 days' end, $5) returning id`, [co, emp, title, status, deadline]))[0].id);
  const past = new Date(Date.now() - 86400000).toISOString(), future = new Date(Date.now() + 30 * 86400000).toISOString();
  const expired = await job("Expired role", "published", past), pausedExpired = await job("Paused expired", "paused", past);
  const draftExpired = await job("Draft expired", "draft", past), live = await job("Live role", "published", future), open = await job("Open role", "published", null);
  const apply = async (s, j) => (await as(s, "insert into public.applications (job_id, student_id) values ($1,$2) returning id", [j, s])).rows[0].id;
  const recentJob = await job("Recent applicants", "published", future);
  const a1 = await apply(s1, live), a2 = await apply(s2, live), a3 = await apply(s1, open), a4 = await apply(s2, recentJob);
  await aged(async () => { await op("update public.applications set applied_at = now() - interval '3 days' where id = $1", [a4]); });
  await aged(async () => { await op("update public.applications set applied_at = now() - interval '8 days' where id = any($1)", [[a1, a2, a3]]); });
  await as(emp, "update public.applications set status='under_review' where id=$1", [a3]);
  const statusOf = async (id) => (await op("select status from public.jobs where id=$1", [id]))[0].status;
  const notes = async (type) => (await op("select title, body from public.notifications where user_id=$1 and type=$2", [emp, type]));

  // ---------- 023 daily jobs ----------
  check("023: students and visitors cannot run the private job", !!(await as(s1, "select private.run_daily_jobs()")).error && !!(await as(null, "select private.run_daily_jobs()")).error);
  check("023: a student cannot press 'run now'", !!(await as(s1, "select public.admin_run_daily_jobs()")).error);
  check("023: an employer cannot press 'run now'", !!(await as(emp, "select public.admin_run_daily_jobs()")).error);
  const run1 = await as(adm, "select public.admin_run_daily_jobs() r");
  const r1 = run1.rows?.[0]?.r;
  check("023: an admin runs it; 2 listings closed, 1 reminder, 1 old counter pruned", r1?.closed === 2 && r1?.reminders === 1 && r1?.pruned === 1, JSON.stringify(r1 ?? run1.error));
  check("023: expired published and paused listings are closed", (await statusOf(expired)) === "closed" && (await statusOf(pausedExpired)) === "closed");
  check("023: drafts, live and no-deadline listings are untouched", (await statusOf(draftExpired)) === "draft" && (await statusOf(live)) === "published" && (await statusOf(open)) === "published");
  check("023: closed_at is set", (await op("select count(*)::int n from public.jobs where id=$1 and closed_at is not null", [expired]))[0].n === 1);
  check("023: the owner is told about each closed listing", (await notes("job_closed")).length === 2);
  const waiting = await notes("applicants_waiting");
  check("023: one reminder for the listing with 2 students waiting 7+ days (answered ones do not count)", waiting.length === 1 && /^2 students are waiting/.test(waiting[0].title), JSON.stringify(waiting));
  check("023: the reminder names no student", !/Asha|Ravi/.test(JSON.stringify(waiting)));
  const r2 = (await op("select private.run_daily_jobs(now()) r"))[0].r;
  check("023: running again the same day sends nothing new", r2.closed === 0 && r2.reminders === 0);
  const r3 = (await op("select private.run_daily_jobs(now() + interval '8 days') r"))[0].r;
  check("023: a week later the reminder comes again (and the newer listing now has students waiting 7+ days too)", r3.reminders === 2, JSON.stringify(r3));
  check("023: run log for admins (newest first, by-admin flag)", (await as(adm, "select * from public.admin_daily_job_runs()")).rows?.length === 3 && (await as(adm, "select by_admin from public.admin_daily_job_runs()")).rows?.at(-1)?.by_admin === true);
  check("023: students cannot read the run log", !!(await as(s1, "select * from public.admin_daily_job_runs()")).error);

  // ---------- 024 e-mail outbox ----------
  await op("insert into private.app_secrets (name, sha256_hex) values ('email_worker', $1)", [sha(TOKEN)]);
  const outboxFor = async (uid) => (await op("select subject, status from private.email_outbox where user_id=$1 order by id", [uid]));
  check("024: the notifications above were queued as e-mails for the owner", (await outboxFor(emp)).length >= 3);
  const notify = (uid, type, title = "Hello") => op("insert into public.notifications (user_id, type, title, body, link) values ($1,$2,$3,'Body','/student')", [uid, type, title]);
  await notify(s1, "application_status", "Your application moved");
  check("024: a student's application update is queued", (await outboxFor(s1)).some((o) => o.subject === "Your application moved" && o.status === "queued"));
  if (before.length) { // 012 is there: Settings switches apply
    await op("insert into public.user_settings (user_id, data) values ($1, '{\"notifications\":{\"applicationUpdates\":false}}')", [s2]);
    await notify(s2, "application_status", "Off");
    await notify(s2, "job_closed", "Always");
    check("024: a kind switched off in Settings is not e-mailed; kinds without a switch still are", !(await outboxFor(s2)).some((o) => o.subject === "Off") && (await outboxFor(s2)).some((o) => o.subject === "Always"));
  }
  await op("update public.profiles set is_suspended = true where id=$1", [s2]);
  await notify(s2, "job_closed", "Suspended");
  check("024: suspended accounts get no e-mail", !(await outboxFor(s2)).some((o) => o.subject === "Suspended"));
  check("024: nobody can read the outbox or the secrets", !!(await as(s1, "select * from private.email_outbox")).error && !!(await as(adm, "select * from private.app_secrets")).error);
  check("024: a wrong token is refused", !!(await as(null, "select * from public.email_claim_batch($1, 5)", ["x".repeat(40)])).error);
  await op("insert into private.app_secrets (name, sha256_hex) values ('email_worker_short', $1)", [sha("short")]);
  await op("update private.app_secrets set name = 'email_worker_long' where name = 'email_worker'");
  await op("update private.app_secrets set name = 'email_worker' where name = 'email_worker_short'");
  check("024: a short token is refused even when its hash is stored", !!(await as(null, "select * from public.email_claim_batch($1, 5)", ["short"])).error);
  await op("delete from private.app_secrets where name = 'email_worker'");
  await op("update private.app_secrets set name = 'email_worker' where name = 'email_worker_long'");
  const batch = await as(null, "select * from public.email_claim_batch($1, 100)", [TOKEN]);
  check("024: the worker with the right token gets the queued e-mails with address and name", (batch.rows?.length ?? 0) >= 4 && batch.rows.every((r) => /@t\.test$/.test(r.email)), batch.error);
  check("024: a second claim gets nothing (they are being sent)", (await as(null, "select * from public.email_claim_batch($1, 100)", [TOKEN])).rows?.length === 0);
  const [first, second] = batch.rows;
  await as(null, "select public.email_mark($1,$2,true)", [TOKEN, first.id]);
  await as(null, "select public.email_mark($1,$2,false,'smtp down')", [TOKEN, second.id]);
  const st = async (id) => (await op("select status, attempts, last_error from private.email_outbox where id=$1", [id]))[0];
  check("024: sent is recorded", (await st(first.id)).status === "sent");
  check("024: a failure goes back to the queue with the error", (await st(second.id)).status === "queued" && (await st(second.id)).last_error === "smtp down");
  check("024: marking with a wrong token is refused", !!(await as(null, "select public.email_mark($1,$2,true)", ["y".repeat(40), second.id])).error);
  await op("update private.email_outbox set status='sending', locked_at = now() where status = 'queued'");
  const stuck = batch.rows[2].id;
  await op("update private.email_outbox set locked_at = now() - interval '11 minutes' where id=$1", [stuck]);
  const retaken = await as(null, "select id from public.email_claim_batch($1, 100)", [TOKEN]);
  check("024: only e-mails stuck in 'sending' for 10+ minutes are taken again", retaken.rows?.length === 1 && retaken.rows[0].id === stuck, JSON.stringify(retaken.rows));
  await op("update private.email_outbox set status='sending', attempts=5 where id=$1", [second.id]);
  await as(null, "select public.email_mark($1,$2,false,'bounced')", [TOKEN, second.id]);
  check("024: after 5 tries it stops as failed", (await st(second.id)).status === "failed");
  await op("delete from auth.users where id=$1", [s1]);
  check("024: e-mails go with the account", (await op("select count(*)::int n from private.email_outbox where user_id=$1", [s1]))[0].n === 0);

  // ---------- rollbacks ----------
  for (const re of [/000024_/, /000023_/, /000022_/]) await db.exec(read("proposed", rollbackFile(re)));
  const gone = (await op(`select to_regclass('private.email_outbox') a, to_regclass('private.daily_job_runs') b, to_regclass('private.rate_buckets') c,
    to_regprocedure('public.rate_hit(text,integer,integer)') d, to_regprocedure('public.admin_run_daily_jobs()') e`))[0];
  check("rollbacks remove 024, 023 and 022 completely", Object.values(gone).every((v) => v === null), JSON.stringify(gone));
  check("rollbacks keep closed listings and notifications", (await statusOf(expired)) === "closed" && (await notes("job_closed")).length === 2);
  check("notifications still work after the rollback", !(await notify(emp, "job_closed", "after").then(() => null, (e) => e)));
  for (const re of [/000022_/, /000023_/, /000024_/]) await db.exec(read("proposed", proposedFile(re)));
  check("022-024 apply again after the rollbacks", (await op("select to_regclass('private.email_outbox') a"))[0].a !== null);
  return t.done();
}

const ok1 = await suite("022-024 (with 012)", [/000012_/]);
const ok2 = process.env.QUICK ? true : await suite("022-024 after 009-021", ALL);
process.exit(ok1 && ok2 ? 0 : 1);
