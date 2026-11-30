/**
 * Migration 014 (admin weekly metrics): behaviour, permissions, backfill and rollback.
 * LOCAL PGlite ONLY (see pglite-helpers.mjs). The same scenarios run twice: without migration 009, and with 009 + 010-013 underneath,
 * because the live database may get 014 before or after 009.
 * Run: npm run test:admin-metrics
 */
import fs from "node:fs";
import path from "node:path";
import { makeDb, proposedFile, read, rollbackFile, root, runner } from "./pglite-helpers.mjs";

const MIG = /^20261117000014_.*\.sql$/;
let allOk = true;

async function suite(label, with009) {
  console.log(`\n=========== ${label} ===========`);
  const proposed = with009 ? [/^20261105000009_/, /^20261112000010_/, /^20261112000011_/, /^20261115000012_/, /^20261115000013_/, MIG] : [MIG];
  const db = await makeDb(proposed);
  const { check, op, as, user, admin, aged, done } = runner(db);

  // ---- people and companies -----------------------------------------------------------------------------------
  const adm = await admin();
  const e1 = await user("employer", "Emp One"), e2 = await user("employer", "Emp Two"), e3 = await user("employer", "Emp Three");
  const stu = []; for (let i = 0; i < 8; i++) stu.push(await user("student", `Student ${i}`));
  const company = async (owner, slug, status) => (await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,$2,$3,$4) returning id", [owner, slug, slug, status]))[0].id;
  const c1 = await company(e1, "verified-one", "approved"), c3 = await company(e3, "verified-three", "approved"), c2 = await company(e2, "unverified-two", "pending");
  const TEXT = "A real beginner friendly role with clear duties.";
  // Seeded in trigger-skipping mode: migration 009 does not let anyone insert a published listing without an approval record.
  const opJob = async (co, owner, title, status, extra = "") => aged(async () => (await op(`insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status,published_at ${extra ? "," + extra.split("|")[0] : ""})
    values ($1,$2,$3,'${TEXT}','internship','remote','full_time','internship','Chennai',false,$4::public.job_status, case when $4::public.job_status in ('published','closed') then now() end ${extra ? "," + extra.split("|")[1] : ""}) returning id`, [co, owner, title, status]))[0].id);
  const j1 = await opJob(c1, e1, "Live One", "published");
  const j2 = await opJob(c1, e1, "Live Two", "published");
  await opJob(c1, e1, "Live With Deadline", "published", "application_deadline|now() + interval '1 day'");
  await opJob(c1, e1, "Expired", "published", "application_deadline|now() - interval '1 day'");
  await opJob(c1, e1, "Closed", "closed");
  await opJob(c2, e2, "Live But Unverified Company", "published");

  // ---- metric 1: real flows through the real guards, then time is moved back -------------------------------------
  const apply = async (student, job) => {
    const r = await as(student, "insert into public.applications (job_id, student_id) values ($1,$2) returning id", [job, student]);
    if (r.error) throw new Error("apply failed: " + r.error);
    return r.rows[0].id;
  };
  const move = (owner, app, status) => as(owner, "update public.applications set status=$2 where id=$1 returning id", [app, status]);
  const A = await apply(stu[0], j1);   // answered on day 2, moved again later
  const B = await apply(stu[1], j1);   // the student withdraws, nobody answered
  const C = await apply(stu[2], j1);   // answered, but after 10 days
  const D = await apply(stu[3], j2);   // never answered
  const E = await apply(stu[4], j2);   // too new (3 days)
  const F = await apply(stu[5], j2);   // too old (40 days)
  const G = await apply(stu[6], j1);   // answered in 1 day, then the student withdrew
  check("an employer's first status change is recorded", (await move(e1, A, "under_review")).rows?.length === 1 && (await op("select count(*)::int n from private.application_responses where application_id=$1", [A]))[0].n === 1);
  const firstAt = (await op("select responded_at from private.application_responses where application_id=$1", [A]))[0].responded_at;
  await move(e1, A, "shortlisted");
  check("a later status change does not overwrite the first response time", String((await op("select responded_at from private.application_responses where application_id=$1", [A]))[0].responded_at) === String(firstAt));
  check("a student's own withdrawal is not recorded as an answer", (await as(stu[1], "update public.applications set status='withdrawn' where id=$1 returning id", [B])).rows?.length === 1 && (await op("select count(*)::int n from private.application_responses where application_id=$1", [B]))[0].n === 0);
  const H = await apply(stu[7], j2);
  await op("update public.applications set status='withdrawn' where id=$1", [H]); // set by an operator, not by the student
  check("a 'withdrawn' status is never an answer, whoever sets it", (await op("select count(*)::int n from private.application_responses where application_id=$1", [H]))[0].n === 0);
  await op("delete from public.applications where id=$1", [H]); // keep the later counts exact
  await move(e1, C, "under_review");
  await move(e1, G, "under_review");
  check("the student withdrawing after an answer keeps the first response", (await as(stu[6], "update public.applications set status='withdrawn' where id=$1 returning id", [G])).rows?.length === 1 && (await op("select count(*)::int n from private.application_responses where application_id=$1", [G]))[0].n === 1);
  await aged(async () => {
    const set = (id, applied, statusUpdated, responded) => Promise.all([
      op("update public.applications set applied_at = now() - ($2 || ' days')::interval, created_at = now() - ($2 || ' days')::interval, status_updated_at = now() - ($3 || ' days')::interval where id=$1", [id, String(applied), String(statusUpdated)]),
      responded == null ? null : op("update private.application_responses set responded_at = now() - ($2 || ' days')::interval where application_id=$1", [id, String(responded)]),
    ]);
    await set(A, 25, 5, 23);   // answered 2 days after applying; last change 5 days ago
    await set(B, 20, 20, null);
    await set(C, 20, 10, 10);  // answered 10 days after applying
    await set(D, 15, 15, null);
    await set(E, 3, 3, null);
    await set(F, 40, 40, null);
    await set(G, 12, 0, 11);   // answered 1 day after applying, withdrawn just now
  });

  // ---- metrics 3, 4, 7 fixtures ------------------------------------------------------------------------------
  await op("update public.profiles set full_name='Asha Complete' where id=$1", [stu[0]]);
  await op("update public.student_profiles set college='ABC College', degree='B.Tech AI&DS' where profile_id=$1", [stu[0]]);
  const [sk] = await op("select id from public.skills limit 1");
  await op("insert into public.student_skills (student_id, skill_id) values ($1,$2)", [stu[0], sk.id]);
  await op("insert into public.resumes (student_id,label,storage_path,file_name,mime_type,size_bytes) values ($1,'CV',$2,'cv.pdf','application/pdf',1000)", [stu[0], `${stu[0]}/cv.pdf`]);
  await op("update public.student_profiles set college='XYZ', degree='BBA' where profile_id=$1", [stu[1]]); // incomplete: no skill, no resume
  const report = (reporter, status) => aged(() => op("insert into public.reports (reporter_id,job_id,reason,details,status) values ($1,$2,'other','This is a long enough detail text for the check.',$3) returning id", [reporter, j1, status]));
  await report(stu[0], "resolved"); await report(stu[1], "dismissed");
  const [oldReport] = await report(stu[2], "resolved");
  await aged(() => op("update public.reports set updated_at = now() - interval '40 days' where id=$1", [oldReport.id]));

  // ---- metric 6: review cycles ---------------------------------------------------------------------------------
  const draft = async (owner, co, title) => (await as(owner, `insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status)
    values ($1,$2,$3,'${TEXT}','internship','remote','full_time','internship','Chennai',false,'draft') returning id`, [co, owner, title])).rows?.[0]?.id;
  const submit = (owner, id) => as(owner, "update public.jobs set status='published' where id=$1 returning status", [id]);
  const adminDecide = async (id, decision) => {
    if (decision === "published" && with009) return as(adm, "select (public.approve_job($1, (select content_version from public.jobs where id=$1))).status", [id]);
    return as(adm, "update public.jobs set status=$2 where id=$1 returning status", [id, decision]);
  };
  const K1 = await draft(e2, c2, "K1 published by admin"), K2 = await draft(e2, c2, "K2 rejected by admin"), K3 = await draft(e2, c2, "K3 withdrawn"), K4 = await draft(e2, c2, "K4 still waiting");
  for (const k of [K1, K2, K3, K4]) {
    const s = await submit(e2, k);
    check(`unverified company: submitting ${k.slice(0, 4)} sends it to review and opens a cycle`, s.rows?.[0]?.status === "pending_review" && (await op("select count(*)::int n from private.job_review_times where job_id=$1 and decided_at is null", [k]))[0].n === 1, JSON.stringify(s));
  }
  check("a second 'submit' while waiting does not open a second cycle", (await submit(e2, K1)).rows?.length === 1 && (await op("select count(*)::int n from private.job_review_times where job_id=$1", [K1]))[0].n === 1);
  check("admin publishes K1", (await adminDecide(K1, "published")).rows?.[0]?.status === "published");
  check("admin rejects K2", (await adminDecide(K2, "rejected")).rows?.[0]?.status === "rejected");
  check("employer withdraws K3 back to draft", (await as(e2, "update public.jobs set status='draft' where id=$1 returning status", [K3])).rows?.[0]?.status === "draft");
  const decisionOf = async (k) => (await op("select decision from private.job_review_times where job_id=$1 order by id desc limit 1", [k]))[0]?.decision;
  check("decisions are recorded as published / rejected / withdrawn", (await decisionOf(K1)) === "published" && (await decisionOf(K2)) === "rejected" && (await decisionOf(K3)) === "withdrawn", `${await decisionOf(K1)} ${await decisionOf(K2)} ${await decisionOf(K3)}`);
  // K5: verified company, waiting in pending_review (it was set by hand), then the employer publishes it: not a review.
  const K5 = await draft(e3, c3, "K5 self published");
  await as(e3, "update public.jobs set status='pending_review' where id=$1", [K5]);
  check("a listing parked in pending_review opens a review cycle", (await op("select count(*)::int n from private.job_review_times where job_id=$1 and decided_at is null", [K5]))[0].n === 1);
  await as(e3, "update public.jobs set status='published' where id=$1", [K5]);
  const d5 = await decisionOf(K5);
  if (d5 === "self_published") {
    check("a verified company publishing its own waiting listing is 'self_published', not a moderator decision", true);
    await aged(() => op("update public.jobs set application_deadline = now() - interval '1 day' where id=$1", [K5])); // keep it out of metrics 2 and 5
  } else {
    check("(009) the employer cannot publish a listing that is in review: the cycle stays open for a moderator", d5 == null && (await op("select status from public.jobs where id=$1", [K5]))[0].status === "pending_review", String(d5));
    await op("delete from public.jobs where id=$1", [K5]); // keep the later counts exact
  }
  // K2: the employer sends the rejected listing back: a NEW cycle opens, the old one stays closed.
  await submit(e2, K2);
  check("re-submitting a rejected listing opens a new cycle and keeps the old one", (await op("select count(*)::int n from private.job_review_times where job_id=$1", [K2]))[0].n === 2 && (await op("select count(*)::int n from private.job_review_times where job_id=$1 and decided_at is null", [K2]))[0].n === 1);
  await aged(async () => {
    await op("update private.job_review_times set submitted_at = decided_at - interval '5 hours' where job_id=$1 and decision='published'", [K1]);
    await op("update private.job_review_times set submitted_at = decided_at - interval '9 hours' where job_id=$1 and decision='rejected'", [K2]);
    await op("update private.job_review_times set submitted_at = now() - interval '30 hours' where job_id=$1 and decided_at is null", [K4]);
    await op("update private.job_review_times set submitted_at = now() - interval '2 hours' where job_id=$1 and decided_at is null", [K2]);
  });
  await op("insert into public.company_verifications (company_id,submitted_by,business_email,created_at) values ($1,$2,'hr@unverified-two.test', now() - interval '3 days')", [c2, e2]);

  // ---- the numbers ---------------------------------------------------------------------------------------------
  console.log("\n== admin_metrics() on known data");
  const call = await as(adm, "select public.admin_metrics() as m");
  const M = call.rows?.[0]?.m;
  check("an admin can call admin_metrics()", !!M, JSON.stringify(call));
  if (M) {
    check("metric 1: 4 mature applications, 2 answered within 7 days -> 50.0 (withdrawn-before-answer, too new and too old are left out)", M.m1.applications === 4 && M.m1.replied === 2 && Number(M.m1.value) === 50, JSON.stringify(M.m1));
    check("metric 2: active listings from verified companies = 3 (expired, closed and unverified-company listings excluded; 2 live listings belong to unverified companies)", M.m2.value === 3 && M.m2.live_from_unverified_companies === 2, JSON.stringify(M.m2));
    check("metric 3: verified employers = 2", M.m3.value === 2, JSON.stringify(M.m3));
    check("metric 4: complete student profiles = 1", M.m4.value === 1, JSON.stringify(M.m4));
    check("metric 5: 6 applications in 30 days / 3 live listings = 2.0", M.m5.applications === 6 && M.m5.active_listings === 3 && Number(M.m5.value) === 2, JSON.stringify(M.m5));
    check("metric 6: 2 reviews (5h and 9h) -> 7.0 hours; withdrawn and self-published are not reviews", M.m6.reviews === 2 && Number(M.m6.value) === 7, JSON.stringify(M.m6));
    check("metric 6 extra: 2 listings waiting now, the oldest for 30 hours", M.m6.waiting_now === 2 && Number(M.m6.oldest_waiting_hours) === 30, JSON.stringify(M.m6));
    const published30 = (await op("select count(*)::int n from public.jobs where published_at >= now() - interval '30 days'"))[0].n;
    check(`metric 7: 1 upheld report in 30 days (older and dismissed excluded), ${published30} listings published -> ${(100 / published30).toFixed(2)} per 100`, M.m7.upheld_reports === 1 && M.m7.listings === published30 && Number(M.m7.value) === Math.round(10000 / published30) / 100, JSON.stringify(M.m7));
    check("1 company waiting for verification, 3 days", M.companies_waiting.count === 1 && Number(M.companies_waiting.oldest_days) === 3, JSON.stringify(M.companies_waiting));
    const text = JSON.stringify(M);
    check("the result holds numbers only: no names, e-mail addresses or listing titles", !/@|Student|Emp |Asha|Live One/.test(text), text.slice(0, 200));
  }

  // ---- the saved queries agree with the function where the definition is the same ------------------------------
  console.log("\n== saved queries in supabase/metrics/ agree with the function");
  const saved = async (f) => (await op(fs.readFileSync(path.join(root, "metrics", f), "utf8")))[0];
  if (M) {
    check("saved metric 2 = function", Number((await saved("02_active_listings.sql")).value) === M.m2.value);
    check("saved metric 3 = function", Number((await saved("03_verified_employers.sql")).value) === M.m3.value);
    check("saved metric 4 = function", Number((await saved("04_complete_student_profiles.sql")).value) === M.m4.value);
    const s5 = await saved("05_applications_per_live_listing.sql");
    check("saved metric 5 = function", Number(s5.applications) === M.m5.applications && Number(s5.value) === Number(M.m5.value), JSON.stringify(s5));
    const s7 = await saved("07_scam_reports_per_100_listings.sql");
    check("saved metric 7 = function", Number(s7.upheld_reports) === M.m7.upheld_reports && Number(s7.value) === Number(M.m7.value), JSON.stringify(s7));
    const s1 = await saved("01_replied_applications.sql");
    check("saved metric 1 is only an approximation without 014: it leaves withdrawals out but misreads the answered-then-moved application", Number(s1.applications) === 3 && Number(s1.replied) === 0, JSON.stringify(s1));
  }

  // ---- who may call what -----------------------------------------------------------------------------------------
  console.log("\n== permissions");
  for (const [who, uid] of [["a logged-out visitor", null], ["a student", stu[0]], ["an employer", e1]]) {
    for (const fn of ["public.admin_metrics()", "public.admin_save_metric_snapshot('x')", "public.admin_metric_history(8)"]) {
      const r = await as(uid, `select * from ${fn}`);
      check(`${who} cannot call ${fn.split("(")[0]}`, !!r.error && /permission denied|Only an admin/i.test(r.error), r.error ?? "CALL SUCCEEDED");
    }
  }
  for (const t of ["application_responses", "job_review_times", "metric_snapshots"]) {
    const s = await as(stu[0], `select * from private.${t}`), w = await as(e1, `delete from private.${t}`);
    check(`private.${t}: a student cannot read it and an employer cannot delete from it`, !!s.error && !!w.error, `${s.error} | ${w.error}`);
    check(`private.${t}: row-level security is on and there is no policy`, (await op("select relrowsecurity from pg_class where oid = ('private.' || $1)::regclass", [t]))[0].relrowsecurity === true && (await op("select count(*)::int n from pg_policies where schemaname='private' and tablename=$1", [t]))[0].n === 0);
  }
  const priv = (await op("select has_function_privilege('anon','public.admin_metrics()','execute') a, has_function_privilege('authenticated','public.admin_metrics()','execute') b"))[0];
  check("execute is revoked from anon and granted to signed-in users", priv.a === false && priv.b === true, JSON.stringify(priv));

  // ---- snapshots -------------------------------------------------------------------------------------------------
  console.log("\n== saved weekly numbers");
  const todayText = (await op("select to_char(now() at time zone 'utc', 'YYYY-MM-DD') d"))[0].d;
  const s1 = await as(adm, "select to_char(public.admin_save_metric_snapshot('First note'), 'YYYY-MM-DD') as d");
  check("an admin saves this week's numbers (returns today's date)", !s1.error && s1.rows[0].d === todayText, JSON.stringify(s1));
  const row = () => op("select note, numbers->'m3'->>'value' as m3 from private.metric_snapshots");
  check("the snapshot holds the numbers and the note", (await row()).length === 1 && (await row())[0].note === "First note" && (await row())[0].m3 === "2");
  await as(adm, "select public.admin_save_metric_snapshot(null)");
  check("saving again the same day keeps ONE row and keeps the earlier note when none is given", (await row()).length === 1 && (await row())[0].note === "First note");
  await as(adm, "select public.admin_save_metric_snapshot('  Updated note  ')");
  check("a new note replaces the old one (and is trimmed)", (await row())[0].note === "Updated note");
  const tooLong = await as(adm, "select public.admin_save_metric_snapshot($1)", ["x".repeat(2001)]);
  check("a note over 2000 characters is refused", !!tooLong.error);
  await op("insert into private.metric_snapshots (taken_on, numbers) values ((now() at time zone 'utc')::date - 7, '{\"m3\":{\"value\":1}}'), ((now() at time zone 'utc')::date - 14, '{\"m3\":{\"value\":0}}')");
  const h2 = await as(adm, "select taken_on, note from public.admin_metric_history(2)");
  check("history returns the newest first and honours the limit", h2.rows?.length === 2 && h2.rows[0].note === "Updated note", JSON.stringify(h2));
  check("history clamps the limit: 0 gives 1 row, 1000 gives all 3", (await as(adm, "select * from public.admin_metric_history(0)")).rows?.length === 1 && (await as(adm, "select * from public.admin_metric_history(1000)")).rows?.length === 3);

  ok(done());
  await db.close();
}
function ok(v) { if (!v) allOk = false; }

// ---- backfill and rollback (one more database, migration 014 applied on top of existing data) -----------------------
async function backfillAndRollback() {
  console.log("\n=========== backfill and rollback ===========");
  const db = await makeDb([]);
  const { check, op, user, done } = runner(db);
  const e = await user("employer"), s1 = await user("student"), s2 = await user("student"), s3 = await user("student");
  const [co] = await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,'Pre Co','pre-co','pending') returning id", [e]);
  const mk = async (status) => (await op(`insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status) values ($1,$2,$3,'A real beginner friendly role with clear duties.','internship','remote','full_time','internship','Chennai',false,$4) returning id`, [co.id, e, "Pre " + status, status]))[0].id;
  const waiting = await mk("pending_review"), live = await mk("published");
  await db.exec("set session_replication_role = replica");
  const ap = async (s, status) => (await op("insert into public.applications (job_id,student_id,status,applied_at,status_updated_at) values ($1,$2,$3, now() - interval '20 days', now() - interval '18 days') returning id", [live, s, status]))[0].id;
  const answered = await ap(s1, "shortlisted"), withdrawn = await ap(s2, "withdrawn"), unanswered = await ap(s3, "applied");
  await db.exec("set session_replication_role = origin");
  const before = { jobs: (await op("select count(*)::int n from public.jobs"))[0].n, apps: (await op("select count(*)::int n from public.applications"))[0].n };
  let err = null; try { await db.exec(read("proposed", proposedFile(MIG))); } catch (x) { err = x.message; }
  check("014 applies on a database that already has listings and applications", !err, err ?? "");
  check("backfill: the listing waiting for review gets an open cycle", (await op("select count(*)::int n from private.job_review_times where job_id=$1 and decided_at is null", [waiting]))[0].n === 1 && (await op("select count(*)::int n from private.job_review_times where job_id=$1", [live]))[0].n === 0);
  check("backfill: an answered application gets a response row; withdrawn and unanswered get none", (await op("select count(*)::int n from private.application_responses where application_id=$1", [answered]))[0].n === 1 && (await op("select count(*)::int n from private.application_responses where application_id in ($1,$2)", [withdrawn, unanswered]))[0].n === 0);
  let again = null; try { await db.exec(read("proposed", proposedFile(MIG))); } catch (x) { again = x.message; }
  check("014 can be applied a second time without error or duplicate rows", !again && (await op("select count(*)::int n from private.job_review_times"))[0].n === 1 && (await op("select count(*)::int n from private.application_responses"))[0].n === 1, again ?? "");
  const state = async () => (await op(`select
      (to_regprocedure('public.admin_metrics()') is not null and to_regprocedure('public.admin_save_metric_snapshot(text)') is not null and to_regprocedure('public.admin_metric_history(integer)') is not null) as fns,
      (to_regclass('private.application_responses') is not null and to_regclass('private.job_review_times') is not null and to_regclass('private.metric_snapshots') is not null) as tables,
      (select count(*)::int from pg_trigger where tgname in ('applications_track_response','jobs_track_review')) as triggers`))[0];
  const present = await state();
  check("before the rollback the three functions, three tables and two triggers exist (so the checks below can fail)", present.fns && present.tables && present.triggers === 2, JSON.stringify(present));
  let rb = null; try { await db.exec(read("proposed", rollbackFile(MIG))); } catch (x) { rb = x.message; }
  check("the rollback runs", !rb, rb ?? "");
  const gone = await state();
  check("after the rollback the functions, tables and triggers are gone", !gone.fns && !gone.tables && gone.triggers === 0 && (await op("select to_regprocedure('public.admin_metrics()') is null as a, to_regprocedure('public.admin_save_metric_snapshot(text)') is null as b, to_regprocedure('public.admin_metric_history(integer)') is null as c"))[0].a, JSON.stringify(gone));
  check("the rollback left listings and applications untouched", (await op("select count(*)::int n from public.jobs"))[0].n === before.jobs && (await op("select count(*)::int n from public.applications"))[0].n === before.apps);
  let reapply = null; try { await db.exec(read("proposed", proposedFile(MIG))); } catch (x) { reapply = x.message; }
  check("after a rollback 014 can be applied again", !reapply, reapply ?? "");
  ok(done());
  await db.close();
}

const guarded = async (name, fn) => { try { await fn(); } catch (e) { console.log(`  FAIL  ${name} crashed: ${String(e.message ?? e).slice(0, 300)}`); allOk = false; } };
await guarded("suite without 009", () => suite("migration 014 on top of 001-007 only", false));
await guarded("suite with 009", () => suite("migration 014 on top of 009 + 010-013", true));
await guarded("backfill and rollback", backfillAndRollback);
console.log(allOk ? "\nALL SUITES PASSED" : "\nSOME CHECKS FAILED");
process.exit(allOk ? 0 : 1);
