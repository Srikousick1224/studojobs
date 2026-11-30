/**
 * Two checks from the Big Engineering Plan (sections 6 and 9), on PGlite (not real Supabase):
 *  1. The saved weekly-metrics queries in supabase/metrics/ run and return the numbers we expect on known data.
 *  2. A policy matrix: for EVERY public table, a logged-out visitor cannot write, and an unrelated student cannot read other people's private rows.
 * Run: npm run test:metrics-rls
 */
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const db = new PGlite();
const SHIM = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb not null default '{}'::jsonb, raw_app_meta_data jsonb not null default '{"provider":"email"}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null, name text not null);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:greatest(cardinality(string_to_array(name, '/')) - 1, 0)] $$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to authenticated, service_role;
grant select on storage.objects to anon;
`;
let passed = 0, failed = 0;
const check = (name, ok, detail = "") => { if (ok) passed++; else failed++; console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  -> " + detail : ""}`); };
async function as(uid, sql) {
  await db.exec("begin");
  try {
    await db.exec(`set local role ${uid ? "authenticated" : "anon"}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
    const r = await db.query(sql); await db.exec("commit"); return { rows: r.rows };
  } catch (e) { await db.exec("rollback"); return { error: String(e.message ?? e) }; }
}
const op = async (sql, p = []) => (await db.query(sql, p)).rows;
const user = async (role) => { const id = randomUUID(); await db.query("insert into auth.users (id,email,raw_user_meta_data) values ($1,$2,$3)", [id, `${id}@t.test`, JSON.stringify({ role, full_name: "Test " + role })]); return id; };

await db.exec(SHIM);
const migDir = path.join(root, "migrations");
for (const f of fs.readdirSync(migDir).filter((x) => x.endsWith(".sql")).sort()) await db.exec(fs.readFileSync(path.join(migDir, f), "utf8"));

// ---- known data --------------------------------------------------------------------------------------------
const s1 = await user("student"), s2 = await user("student"), s3 = await user("student"), e1 = await user("employer");
// Fixtures need exact timestamps, which the guard triggers would overwrite; replica mode skips triggers for this setup only.
await db.exec("set session_replication_role = replica");
const [co] = await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,'Acme Test Co','acme-test-co','approved') returning id", [e1]);
const mkJob = async (title, extra = "") => (await op(`insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status,published_at,created_at ${extra ? "," + extra.split("|")[0] : ""})
  values ($1,$2,$3,'A real beginner friendly role with clear duties.','internship','remote','full_time','internship','Chennai',false,'published', now() - interval '10 hours', now() - interval '12 hours' ${extra ? "," + extra.split("|")[1] : ""}) returning id`, [co.id, e1, title]))[0].id;
const j1 = await mkJob("Open Role One");
const j2 = await mkJob("Open Role Two");
await mkJob("Expired Role X", "application_deadline|now() + interval '1 hour'"); // still active
await op("update public.jobs set application_deadline = now() + interval '1 day' where title='Expired Role X'");
const j4 = await mkJob("Closed Role Four"); await op("update public.jobs set status='closed' where id=$1", [j4]);

// 3 applications, 8-20 days old: one replied in 2 days, one not replied, one replied after 9 days (too late). Plus 1 brand new (not counted).
const ap = async (job, student, daysAgo, status, repliedAfterDays) => (await op(`insert into public.applications (job_id,student_id,status,applied_at,status_updated_at) values ($1,$2,$3, now() - ($4 || ' days')::interval, now() - ($4 || ' days')::interval + ($5 || ' days')::interval) returning id`, [job, student, status, String(daysAgo), String(repliedAfterDays)]))[0].id;
const a1 = await ap(j1, s1, 15, "shortlisted", 2);
await ap(j1, s2, 15, "applied", 0);
await ap(j2, s1, 15, "rejected", 9);
await ap(j2, s2, 1, "applied", 0);
await op("insert into public.reports (reporter_id,job_id,reason,details,status) values ($1,$2,'other','This is a long enough detail text for the check.','resolved')", [s1, j1]);
await op("insert into public.reports (reporter_id,job_id,reason,details,status) values ($1,$2,'other','Another long enough detail text for the check.','dismissed')", [s2, j1]);
// complete profile: s1 only
await op("update public.profiles set full_name='Asha V' where id=$1", [s1]);
await op("update public.student_profiles set college='ABC College', degree='B.Tech AI&DS' where profile_id=$1", [s1]);
const [sk] = await op("select id from public.skills limit 1");
await op("insert into public.student_skills (student_id, skill_id) values ($1,$2)", [s1, sk.id]);
await op("insert into public.resumes (student_id,label,storage_path,file_name,mime_type,size_bytes) values ($1,'CV',$2,'cv.pdf','application/pdf',1000) returning id", [s1, `${s1}/cv.pdf`]);
await op("update public.profiles set full_name='Bala K' where id=$1", [s2]); // s2: no college/skill/resume -> incomplete

await db.exec("set session_replication_role = origin");
// ---- 1. metrics --------------------------------------------------------------------------------------------
console.log("\n== Weekly metrics queries on known data");
const m = async (f) => (await op(fs.readFileSync(path.join(root, "metrics", f), "utf8")))[0];
let r;
r = await m("01_replied_applications.sql");
check("metric 1: 3 mature applications, 1 replied within 7 days -> 33.3%", Number(r.applications) === 3 && Number(r.replied) === 1 && Number(r.value) === 33.3, JSON.stringify(r));
check("metric 2: active listings = 3 (closed one excluded)", Number((await m("02_active_listings.sql")).value) === 3);
check("metric 3: verified employers = 1", Number((await m("03_verified_employers.sql")).value) === 1);
check("metric 4: complete student profiles = 1", Number((await m("04_complete_student_profiles.sql")).value) === 1);
r = await m("05_applications_per_live_listing.sql");
check("metric 5: 4 applications / 3 live listings = 1.3", Number(r.value) === 1.3, JSON.stringify(r));
r = await m("06_time_to_first_review.sql");
check("metric 6 (proxy): listings published 2h after creation -> 2.0 hours", Number(r.value) === 2 && Number(r.listings) === 4, JSON.stringify(r));
r = await m("07_scam_reports_per_100_listings.sql");
check("metric 7: 1 upheld report, 4 listings -> 25 per 100 (dismissed excluded)", Number(r.upheld_reports) === 1 && Number(r.value) === 25, JSON.stringify(r));
const asStudent = await as(s1, fs.readFileSync(path.join(root, "metrics", "02_active_listings.sql"), "utf8"));
check("metrics are operator queries: still read-only SQL (no write keywords)", fs.readdirSync(path.join(root, "metrics")).every((f) => !/\b(insert|update|delete|drop|alter|truncate|grant)\b/i.test(fs.readFileSync(path.join(root, "metrics", f), "utf8").replace(/--.*$/gm, ""))));
void asStudent;

// ---- 2. policy matrix ----------------------------------------------------------------------------------------
console.log("\n== Policy matrix: every public table");
await op("insert into public.saved_jobs (student_id,job_id) values ($1,$2)", [s1, j1]);
await op("insert into public.notifications (user_id,type,title) values ($1,'test','Hello')", [s1]);
await op("insert into public.interviews (application_id,scheduled_by,scheduled_at,mode) values ($1,$2, now() + interval '2 days','phone')", [a1, e1]);
await op("insert into public.company_verifications (company_id,submitted_by,business_email) values ($1,$2,'hr@acme.test')", [co.id, e1]);
const tables = (await op("select tablename from pg_tables where schemaname='public' order by 1")).map((x) => x.tablename);
check(`found ${tables.length} public tables, all with RLS on`, tables.length >= 16 && (await op("select count(*)::int n from pg_tables where schemaname='public' and not rowsecurity"))[0].n === 0);
for (const t of tables) {
  const w = await as(null, `insert into public.${t} default values`);
  check(`anon cannot write to ${t}`, !!w.error && /row-level security|permission denied/i.test(w.error), w.error ?? "WRITE SUCCEEDED");
}
// Private rows: a stranger (s3, applied nowhere, owns nothing) and a logged-out visitor see none of them.
const PRIVATE = ["resumes", "applications", "saved_jobs", "interviews", "notifications", "company_verifications", "reports", "student_skills", "student_profiles", "employer_profiles"];
for (const t of PRIVATE) {
  const total = (await op(`select count(*)::int n from public.${t}`))[0].n;
  const anon = await as(null, `select count(*)::int n from public.${t}`);
  const stranger = await as(s3, `select count(*)::int n from public.${t} where false or true`);
  const strangerOwn = await as(s3, `select count(*)::int n from public.${t}`);
  check(`${t}: anon sees none of the ${total} rows`, total > 0 ? (anon.error || anon.rows[0].n === 0) : true, JSON.stringify(anon));
  const seen = strangerOwn.error ? 0 : strangerOwn.rows[0].n;
  const ownRows = t === "student_profiles" || t === "student_skills" ? 0 : 0;
  check(`${t}: an unrelated student sees none of other people's rows`, total > 0 ? seen <= ownRows + (t === "student_profiles" ? 1 : 0) : true, `saw ${seen} of ${total}`);
  void stranger;
}
// Cross-student: s2 must not read s1's resume or notifications or applications of s1.
for (const [t, col] of [["resumes", "student_id"], ["notifications", "user_id"], ["saved_jobs", "student_id"], ["applications", "student_id"]]) {
  const x = await as(s2, `select count(*)::int n from public.${t} where ${col}='${s1}'`);
  check(`${t}: student 2 cannot read student 1's rows`, !x.error && x.rows[0].n === 0, JSON.stringify(x));
}
check("a student can still read their OWN resume (policy is not simply 'deny all')", (await as(s1, "select count(*)::int n from public.resumes")).rows?.[0]?.n === 1);
const pub = await as(null, "select count(*)::int n from public.jobs where status='published'");
check("anon can see published jobs (public by design)", pub.rows?.[0]?.n === 3, JSON.stringify(pub));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
