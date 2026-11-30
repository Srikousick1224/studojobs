// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// "Download my data" must be COMPLETE even when the hosted API caps one request at 1000 rows (Q16 in docs/DECISIONS_PENDING.md).
// The stand-in can behave like that cap (POST /__max-rows). The journey checks, over HTTP as signed-in people:
//   - positive control: with the cap on, one plain request really is cut at the cap (so the test can fail),
//   - a section bigger than the cap is in the file completely and once each, even when the cap is smaller than the app's page size,
//   - a section keyed by two columns (skills) is complete too, and a complete file carries no "incomplete" warning,
//   - an employer's download (company and listings) still works under a tiny cap.
// Creates its own fixtures (e-mail addresses start with "ep-") and removes them at the end. The cap is always switched off again.
import pg from "pg";
import { BASE, COOKIE_NAME, tracker } from "./helpers.mjs";
import { cookieValue, mint } from "../mint-session.mjs";

const t = tracker();
const SUPA = process.env.STANDIN_URL ?? "http://localhost:54331";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const setCap = (n) => fetch(`${SUPA}/__max-rows`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n }) }).then((r) => r.json());
const BIG = 2300; // more than twice the hosted default cap
const STUDENT = "ep-student@test.local";
const EMPLOYER = "ep-employer@test.local";
const JOBS = 60; // more than the smallest cap used below

async function download(email) {
  const res = await fetch(`${BASE}/api/account/export`, { headers: { cookie: `${COOKIE_NAME}=${cookieValue(await mint(email))}` } });
  return { status: res.status, body: await res.json().catch(() => null) };
}
async function cleanup() { await q("delete from companies where slug like 'ep-%'"); await q("delete from auth.users where email like 'ep-%@test.local'"); }

await cleanup();
try {
  const [{ id }] = await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [STUDENT, JSON.stringify({ role: "student", full_name: "EP student" })]);
  await q("update profiles set onboarded_at = now() where id = $1", [id]);
  await q("insert into student_profiles (profile_id) values ($1) on conflict do nothing", [id]);
  await q("insert into notifications (user_id, type, title) select $1, 'ep', 'n' || g from generate_series(1, $2::int) g", [id, BIG]);
  const skillCount = (await q("insert into student_skills (student_id, skill_id) select $1, id from skills order by id limit 30 returning skill_id", [id])).length;
  t.check("fixture: a student with 2300 notifications and 30 skills (the most the database allows)", (await q("select count(*)::int n from notifications where user_id = $1", [id]))[0].n === BIG && skillCount === 30, `skills ${skillCount}`);

  // ---- positive control: the stand-in really behaves like a capped hosted API --------------------------------------------------------
  await setCap(1000);
  const token = (await mint(STUDENT)).access_token;
  const plain = await fetch(`${SUPA}/rest/v1/notifications?select=id&limit=5000`, { headers: { Authorization: `Bearer ${token}`, apikey: "local" } }).then((r) => r.json());
  t.check("control: with the cap on, one plain request is cut at 1000 rows", plain.length === 1000, `got ${plain.length}`);

  // ---- the download under three different caps ---------------------------------------------------------------------------------------
  for (const cap of [1000, 100, 25]) {
    await setCap(cap);
    const r = await download(STUDENT);
    const notes = r.body?.data?.notifications ?? [];
    const skills = r.body?.data?.skills ?? [];
    t.check(`cap ${cap}: the download works`, r.status === 200, `status ${r.status}`);
    t.check(`cap ${cap}: all ${BIG} notifications are in the file`, Array.isArray(notes) && notes.length === BIG, `got ${notes.length}`);
    t.check(`cap ${cap}: every notification appears exactly once`, new Set(notes.map((n) => n.id)).size === BIG);
    t.check(`cap ${cap}: skills (two-column key) are complete and unique`, Array.isArray(skills) && skills.length === skillCount && new Set(skills.map((s) => s.skill_id)).size === skillCount, `got ${skills.length} of ${skillCount}`);
    t.check(`cap ${cap}: a complete file carries no "incomplete" warning`, !!r.body && !("incomplete_sections" in r.body) && !("incomplete_note" in r.body));
    t.check(`cap ${cap}: one-row sections are still one row`, r.body?.data?.profile?.length === 1 && r.body?.data?.student_profile?.length === 1);
    t.check(`cap ${cap}: no internal storage fields leak`, !JSON.stringify(r.body).includes("storage_path"));
  }

  // ---- an employer under a tiny cap --------------------------------------------------------------------------------------------------
  const [{ id: empId }] = await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [EMPLOYER, JSON.stringify({ role: "employer", full_name: "EP employer" })]);
  await q("update profiles set onboarded_at = now() where id = $1", [empId]);
  const [{ id: coId }] = await q("insert into companies (owner_id, name, slug, website, about, verification_status, location) values ($1, 'EP Co', 'ep-co', 'https://ep.example', 'We hire beginners.', 'approved', 'Chennai') returning id", [empId]);
  await q("insert into employer_profiles (profile_id, company_id) values ($1, $2) on conflict (profile_id) do update set company_id = excluded.company_id", [empId, coId]);
  await db.query("begin"); await db.query("set local session_replication_role = replica"); // operator-made listings, whatever the moderation rules are
  await db.query(`insert into jobs (company_id, created_by, title, summary, type, work_mode, employment, level, location, is_paid, status, published_at)
    select $1, $2, 'EP Listing ' || g, 'A real beginner friendly role with clear duties.', 'internship', 'remote', 'full_time', 'internship', 'Chennai', false, 'published', now() from generate_series(1, $3::int) g`, [coId, empId, JOBS]);
  await db.query("commit");
  await setCap(25);
  const e = await download(EMPLOYER);
  const listings = e.body?.data?.listings ?? [];
  t.check("employer, cap 25: the download works", e.status === 200, `status ${e.status}`);
  t.check(`employer, cap 25: all ${JOBS} listings of the company are in the file, once each`, listings.length === JOBS && new Set(listings.map((j) => j.id)).size === JOBS, `file ${listings.length}`);
  t.check("employer, cap 25: the company row is there and no candidate data is", (e.body?.data?.company ?? []).length === 1 && !("applications" in (e.body?.data ?? {})));
} finally {
  await setCap(0);
  await cleanup();
  await db.end();
}
process.exit(t.done() ? 0 : 1);
