// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// Admin "Audit log" page (needs migration 016). A real admin makes real decisions in the browser (approve a company, publish a listing,
// reject a listing, resolve a report) and the log page must show exactly those, newest first, in plain words, with NO private text
// (company names, emails, listing text, report details, notes). Also: the log only ever names admins; non-admins cannot read it
// (page and database function); paging shows every event exactly once; a row of an unexpected shape is counted, not hidden; a database
// without migration 016 gets a clear message.
// Creates its own fixtures (names start with "au-" / "AU ") and removes them, and the audit rows it caused, at the end.
// Runs after the other journeys on purpose: the log already holds whatever their admin steps recorded, so the "only admins" check
// covers all of their activity too. Cleanup uses the documented purge path (session_replication_role = replica).
import fs from "node:fs";
import pg from "pg";
import { mint } from "../mint-session.mjs";
import { axeViolations, BASE, context, describeViolations, launch, seriousOnly, tracker, watch } from "./helpers.mjs";

const SUPA = process.env.SUPABASE_URL_LOCAL ?? "http://localhost:54331";
const t = tracker();
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const MIGRATION = fs.readFileSync(new URL("../../../supabase/proposed/20261119000016_admin_audit_log.sql", import.meta.url), "utf8");

if (!(await q("select to_regprocedure('public.admin_audit_events(integer,bigint)') is not null as ok"))[0].ok) {
  console.log("Migration 016 is not applied to this database: apply it first (bash scripts/dev/up.sh does).");
  process.exit(1);
}
const before = Number((await q("select coalesce(max(id), 0) as m from private.admin_audit_log"))[0].m);

async function purgeAuditRows() { // the documented, deliberate way to remove audit rows: one session, replica role
  await db.query("begin");
  await db.query("set local session_replication_role = replica");
  await db.query("delete from private.admin_audit_log where id > $1", [before]);
  await db.query("commit");
}
async function cleanup() {
  await q("delete from reports where details like 'AU-PRIVATE%'");
  await q("delete from companies where slug like 'au-%'"); // cascades listings and verification requests
  await q("delete from auth.users where email like 'au-%@test.local'");
  await purgeAuditRows();
}
await cleanup();

// ---- fixtures: all written with no signed-in user, so none of them may be logged ------------------------------------------------------------
const admin = (await q("select p.id, p.full_name from public.profiles p join auth.users u on u.id = p.id where u.email = 'admin@test.local'"))[0];
const student = (await q("select id from auth.users where email = 'student@test.local'"))[0].id;
const owner = (await q("insert into auth.users (email, raw_user_meta_data) values ('au-owner@test.local', $1) returning id", [JSON.stringify({ role: "employer", full_name: "AU Private Owner Name" })]))[0].id;
const co = (await q("insert into companies (owner_id, name, slug, website, about, verification_status, location) values ($1, 'AU Secret Company', 'au-secret-company', 'https://au-secret.example', 'AU-PRIVATE-ABOUT text only the company should see.', 'pending', 'Chennai') returning id", [owner]))[0].id;
await q("insert into company_verifications (company_id, submitted_by, business_email, registration_number, notes) values ($1, $2, 'private.au.secret@gmail.com', 'AU-PRIVATE-REG-0001', 'AU-PRIVATE-NOTE for the verifier.')", [co, owner]);
const listing = async (title) => (await q(`insert into jobs (company_id, created_by, title, summary, responsibilities, requirements, type, work_mode, employment, level, location, is_paid, status)
  values ($1, $2, $3, 'AU-PRIVATE-SUMMARY: a real beginner friendly role with clear duties and a weekly demo.', $4, $5, 'internship', 'remote', 'part_time', 'internship', 'Remote', false, 'pending_review') returning id`,
  [co, owner, title, ["Write tests"], ["Python basics"]]))[0].id;
const publishId = await listing("AU Secret Publish Title");
const rejectId = await listing("AU Secret Reject Title");
await q("insert into reports (reporter_id, job_id, reason, details) values ($1, $2, 'misleading_details', 'AU-PRIVATE-REPORT-DETAILS: the pay in this listing does not match what they told me.')", [student, rejectId]);
t.check("fixtures: written with no signed-in user, so nothing was logged for them", Number((await q("select coalesce(max(id), 0) as m from private.admin_audit_log"))[0].m) === before);

const newRows = () => q("select l.*, u.email as actor_email from private.admin_audit_log l left join auth.users u on u.id = l.actor_id where l.id > $1 order by l.id", [before]);
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
const api = async (email, method, path, body) => { // a call to the stand-in's REST API as a signed-in local test user
  const sess = await mint(email);
  const r = await fetch(`${SUPA}/rest/v1/${path}`, { method, headers: { apikey: "local", Authorization: `Bearer ${sess.access_token}`, "Content-Type": "application/json", Prefer: "return=representation" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const SECRETS = ["AU Secret", "AU-PRIVATE", "au-secret", "private.au.secret", "AU Private Owner", "Secret Company", "weekly demo", "does not match what they told me"];

const browser = await launch();
try {
  const ctx = await context(browser, "admin@test.local");
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept()); // "Reject this listing?" uses the browser's own confirm box
  const errs = watch(page);

  // ---- the admin makes real decisions -----------------------------------------------------------------------------------------------------
  await page.goto(`${BASE}/admin/moderation`);
  await page.getByText("AU Secret Publish Title").first().waitFor({ timeout: 20000 });
  const card = (title) => page.locator("div.rounded-2xl", { hasText: title }).first();
  const ver = page.locator("div.rounded-2xl", { hasText: "AU Secret Company" }).filter({ hasText: "Verification checklist" }).first();
  await ver.getByRole("button", { name: "Approve" }).click();
  t.check("company approved (database)", await until(async () => (await q("select verification_status from companies where id = $1", [co]))[0].verification_status === "approved"));
  await card("AU Secret Publish Title").getByRole("button", { name: "Publish" }).click();
  t.check("listing published (database)", await until(async () => (await q("select status from jobs where id = $1", [publishId]))[0].status === "published"));
  await card("AU Secret Reject Title").getByRole("button", { name: "Reject" }).click();
  t.check("listing rejected (database)", await until(async () => (await q("select status from jobs where id = $1", [rejectId]))[0].status === "rejected"));
  const reportCard = page.locator("div.rounded-2xl", { hasText: "AU-PRIVATE-REPORT-DETAILS" }).first();
  await reportCard.getByRole("button", { name: "Resolve" }).click();
  t.check("report resolved (database)", await until(async () => (await q("select status from reports where job_id = $1", [rejectId]))[0].status === "resolved"));

  // an admin edits a company's own text through the API: the log must name the column and keep the text out of itself
  const adminEdit = await api("admin@test.local", "PATCH", `companies?id=eq.${co}`, { about: "AU-PRIVATE-ABOUT-ADMIN-EDIT: text that an admin changed." });
  t.check("the admin's edit of the company text really happened (database)", (await q("select about from public.companies where id = $1", [co]))[0].about.includes("ADMIN-EDIT"), JSON.stringify(adminEdit).slice(0, 200));

  // ---- what the database recorded ------------------------------------------------------------------------------------------------------------
  const rows = await newRows();
  const byTable = (tbl) => rows.filter((r) => r.target_table === tbl);
  t.check("every new row was written by the admin's account", rows.length >= 5 && rows.every((r) => r.actor_id === admin.id), `rows=${rows.length}`);
  t.check("recorded: a company verification request update (status pending to approved)", byTable("company_verifications").some((r) => r.action === "update" && r.detail.from.status === "pending" && r.detail.to.status === "approved"));
  t.check("recorded: the company's own verification status change (pending to approved), made by the database's trigger in the admin's session", byTable("companies").some((r) => r.detail.from.verification_status === "pending" && r.detail.to.verification_status === "approved"));
  t.check("recorded: the listing published and the listing rejected, each with its id", byTable("jobs").some((r) => r.target_id === publishId && r.detail.to.status === "published") && byTable("jobs").some((r) => r.target_id === rejectId && r.detail.to.status === "rejected"));
  t.check("recorded: the admin's text edit names the column 'about' and holds no text from it", byTable("companies").some((r) => r.detail.changed.includes("about") && !("about" in r.detail.to) && !("about" in r.detail.from)));
  t.check("recorded: the report resolved (open to resolved)", byTable("reports").some((r) => r.detail.from.status === "open" && r.detail.to.status === "resolved"));
  const stored = JSON.stringify(rows.map((r) => r.detail));
  t.check("the stored detail holds no private text at all (names, emails, listing text, report text, notes)", SECRETS.every((s) => !stored.includes(s)), stored.slice(0, 300));

  // ---- writes by people who are NOT admins are never logged (a student renames themself, an employer edits their company) ---------------------------------
  const studentFx = (await q("insert into auth.users (email, raw_user_meta_data) values ('au-student@test.local', $1) returning id", [JSON.stringify({ role: "student", full_name: "AU Student Before" })]))[0].id;
  const patch = (email, path, body) => api(email, "PATCH", path, body);
  const countBefore = Number((await q("select count(*) as n from private.admin_audit_log"))[0].n);
  const p1 = await patch("au-student@test.local", `profiles?id=eq.${studentFx}`, { full_name: "AU Student After" });
  const p2 = await patch("au-owner@test.local", `companies?id=eq.${co}`, { about: "AU-PRIVATE-ABOUT edited by the owner after approval." });
  t.check("the non-admin writes really happened (so the logger had its chance to fire)", (await q("select full_name from public.profiles where id = $1", [studentFx]))[0].full_name === "AU Student After" && (await q("select about from public.companies where id = $1", [co]))[0].about.includes("edited by the owner"), JSON.stringify([p1.status, p2.status]));
  t.check("...and none of them was logged", Number((await q("select count(*) as n from private.admin_audit_log"))[0].n) === countBefore);
  t.check("every person named in the whole log is an admin account (so nobody else's activity is recorded)", (await q("select count(*)::int n from private.admin_audit_log l where not exists (select 1 from public.profiles p where p.id = l.actor_id and p.role = 'admin')"))[0].n === 0);

  // ---- what the page shows -------------------------------------------------------------------------------------------------------------------
  await page.goto(`${BASE}/admin/audit`);
  await page.getByRole("heading", { name: "Audit log", level: 1 }).waitFor({ timeout: 20000 });
  await page.getByRole("list", { name: "Audit events" }).waitFor({ timeout: 15000 });
  const items = page.getByRole("list", { name: "Audit events" }).getByRole("listitem");
  const text = (await items.allInnerTexts()).join("\n");
  t.check("the page says what it covers and what it does not (reads and console changes)", await page.getByText(/does not\s+show what an admin only looked at, or changes made directly in the Supabase console/).isVisible());
  t.check("page: 'Updated a listing: status pending review → published' appears", /Updated a listing: status pending review → published/.test(text), text.slice(0, 600));
  t.check("page: 'Updated a listing: status pending review → rejected' appears", /Updated a listing: status pending review → rejected/.test(text));
  t.check("page: 'Updated a company verification request: status pending → approved' appears", /Updated a company verification request: status pending → approved/.test(text));
  t.check("page: 'Updated a company: verification status pending → approved' appears", /Updated a company: verification status pending → approved/.test(text));
  t.check("page: the admin's text edit is shown by column name only ('changed about')", /Updated a company: [^.]*changed about/.test(text), text.slice(0, 600));
  t.check("page: 'Updated a report: status open → resolved' appears", /Updated a report: status open → resolved/.test(text));
  t.check("page: the admin is named by name, and times say UTC", text.includes(`by ${admin.full_name}`) && /\d{1,2} \w{3} \d{4}, \d{2}:\d{2} UTC/.test(text), admin.full_name);
  t.check("page: no private text anywhere on it", SECRETS.every((s) => !text.includes(s)) && SECRETS.every((s) => !(page.url() + "").includes(s)));
  const firstItems = (await items.allInnerTexts()).slice(0, rows.length);
  const newestRow = rows[rows.length - 1];
  t.check("page: newest first (the last thing the admin did is at the top)", firstItems[0].includes(`${newestRow.target_id}`.slice(0, 8)), `${firstItems[0]}`);
  t.check("page: no console errors", errs.length === 0, errs.join(" | "));

  // ---- accessibility with real data (light, dark, phone) ------------------------------------------------------------------------------------
  for (const mode of [{ name: "light", colorScheme: "light", viewport: { width: 1280, height: 900 } }, { name: "dark", colorScheme: "dark", viewport: { width: 1280, height: 900 } }, { name: "phone", colorScheme: "light", viewport: { width: 390, height: 844 } }]) {
    const c = await context(browser, "admin@test.local", { colorScheme: mode.colorScheme, viewport: mode.viewport });
    const p = await c.newPage();
    await p.goto(`${BASE}/admin/audit`);
    await p.getByRole("list", { name: "Audit events" }).waitFor({ timeout: 15000 });
    const bad = seriousOnly(await axeViolations(p));
    t.check(`accessibility scan (${mode.name}): no serious or critical problems`, bad.length === 0, describeViolations(bad));
    if (mode.name === "phone") t.check("phone width: the page itself does not scroll sideways", !(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
    await c.close();
  }

  // ---- paging: every event exactly once, no gap, no overlap; an unreadable row is counted, not hidden ------------------------------------------------
  const syn = Array.from({ length: 60 }, (_, i) => `sy${String(i + 1).padStart(6, "0")}`);
  for (const id of syn) await q("insert into private.admin_audit_log (actor_id, action, target_table, target_id, detail) values ($1, 'update', 'jobs', $2, $3)", [admin.id, id, JSON.stringify({ changed: ["title"], from: {}, to: {} })]);
  await q("insert into private.admin_audit_log (actor_id, action, target_table, target_id, detail) values ($1, 'update', 'jobs', 'weirdrow', '\"not an object\"'::jsonb)", [admin.id]);
  const totalRows = Number((await q("select count(*) as n from private.admin_audit_log"))[0].n);
  const seen = [];
  let pageNo = 0, skippedNotice = 0, firstPageHasOlder = false, lastPageHasOlder = true;
  await page.goto(`${BASE}/admin/audit`);
  for (;;) {
    pageNo++;
    await page.getByRole("list", { name: "Audit events" }).waitFor({ timeout: 15000 });
    const texts = await page.getByRole("list", { name: "Audit events" }).getByRole("listitem").allInnerTexts();
    seen.push(...texts);
    skippedNotice += (await page.getByText(/could not be read/).count());
    if (pageNo === 1) {
      t.check("paging: the first page holds 50 rows (49 readable and 1 counted as unreadable)", texts.length === 49, `${texts.length}`);
      t.check("paging: the unreadable row is reported on the page, not silently dropped", await page.getByText(/1 event on this page could not be read/).isVisible());
    }
    const older = page.getByRole("link", { name: /Older events/ });
    const hasOlder = (await older.count()) > 0;
    if (pageNo === 1) firstPageHasOlder = hasOlder;
    if (!hasOlder) { lastPageHasOlder = false; break; }
    if (pageNo === 1) {
      const minOnPage1 = Number((await q("select min(id) as m from (select id from private.admin_audit_log order by id desc limit 50) s"))[0].m);
      t.check("paging: the 'Older events' link asks for rows below the smallest id of the page", (await older.getAttribute("href")) === `/admin/audit?before=${minOnPage1}`, await older.getAttribute("href"));
    }
    await older.click();
    await page.waitForURL(/before=\d+/);
    if (pageNo > 10) break;
  }
  t.check("paging: a first page that is full offers older events, the last page does not", firstPageHasOlder && !lastPageHasOlder, `first=${firstPageHasOlder} last=${lastPageHasOlder}`);
  t.check("paging: across all pages every readable event appears exactly once (all rows minus the one unreadable row)", seen.length === totalRows - 1, `${seen.length} shown, ${totalRows} rows`);
  const synSeen = syn.filter((id) => seen.filter((s) => s.includes(id)).length === 1);
  t.check("paging: each of the 60 numbered test events appears exactly once (no gap, no overlap at the page boundary)", synSeen.length === 60, `${synSeen.length}`);
  t.check("paging: the unreadable notice was shown once, on one page", skippedNotice === 1, `${skippedNotice}`);
  const order = syn.map((id) => seen.findIndex((s) => s.includes(id)));
  t.check("paging: the numbered events come in newest-first order across pages", order.every((v, i) => i === 0 || v < order[i - 1]));
  await page.goto(`${BASE}/admin/audit?before=1`);
  await page.getByRole("heading", { name: "Audit log", level: 1 }).waitFor();
  t.check("paging: asking for rows below the very first id shows 'Nothing older' and no link on", await page.getByText("Nothing older.").isVisible() && (await page.getByRole("link", { name: /Older events/ }).count()) === 0 && await page.getByRole("link", { name: /Newest events/ }).isVisible());
  await page.goto(`${BASE}/admin/audit?before=abc;drop`);
  await page.getByRole("heading", { name: "Audit log", level: 1 }).waitFor();
  t.check("a 'before' value that is not a plain number is ignored (the newest page is shown, no error)", await page.getByText("Latest events").isVisible());

  // ---- who may read it -------------------------------------------------------------------------------------------------------------------------------------
  const studentCtx = await context(browser, "student@test.local");
  const sp = await studentCtx.newPage();
  await sp.goto(`${BASE}/admin/audit`);
  t.check("a student cannot open the page", !sp.url().includes("/admin/audit") && (await sp.getByRole("heading", { name: "Audit log" }).count()) === 0, sp.url());
  const empCtx = await context(browser, "employer@test.local");
  const ep = await empCtx.newPage();
  await ep.goto(`${BASE}/admin/audit`);
  t.check("an employer cannot open the page", !ep.url().includes("/admin/audit") && (await ep.getByRole("heading", { name: "Audit log" }).count()) === 0, ep.url());
  const anonCtx = await context(browser, null);
  const ap = await anonCtx.newPage();
  await ap.goto(`${BASE}/admin/audit`);
  t.check("a logged-out visitor is sent away", !ap.url().includes("/admin/audit") && (await ap.getByRole("heading", { name: "Audit log" }).count()) === 0, ap.url());
  const rpc = async (email) => {
    const s = email ? await mint(email) : null;
    const r = await fetch(`${SUPA}/rest/v1/rpc/admin_audit_events`, { method: "POST", headers: { apikey: "local", "Content-Type": "application/json", ...(s ? { Authorization: `Bearer ${s.access_token}` } : {}) }, body: "{}" });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const asStudent = await rpc("student@test.local");
  t.check("the database function refuses a student (42501) and returns no rows", asStudent.body?.code === "42501" && !Array.isArray(asStudent.body), JSON.stringify(asStudent).slice(0, 200));
  const asEmployer = await rpc("employer@test.local");
  t.check("the database function refuses an employer (42501)", asEmployer.body?.code === "42501", JSON.stringify(asEmployer).slice(0, 200));
  const asAnon = await rpc(null);
  t.check("the database function refuses a visitor who is not signed in", asAnon.status >= 400 && !Array.isArray(asAnon.body), JSON.stringify(asAnon).slice(0, 200));
  const asAdmin = await rpc("admin@test.local");
  t.check("the same call as an admin returns rows", asAdmin.status === 200 && Array.isArray(asAdmin.body) && asAdmin.body.length > 0, JSON.stringify(asAdmin).slice(0, 200));

  // ---- a database without migration 016 gets a clear message instead of an error page -------------------------------------------------------------
  try {
    await q("drop function public.admin_audit_events(integer, bigint)");
    await page.goto(`${BASE}/admin/audit`);
    await page.getByRole("heading", { name: "Audit log", level: 1 }).waitFor({ timeout: 20000 });
    t.check("without migration 016: a clear message says what is missing, and no event is invented", await page.getByText(/needs database update 016/).isVisible() && (await page.getByRole("list", { name: "Audit events" }).count()) === 0);
  } finally {
    await q(MIGRATION); // written to be applied again safely
  }
  await page.goto(`${BASE}/admin/audit`);
  await page.getByRole("list", { name: "Audit events" }).waitFor({ timeout: 20000 });
  t.check("after the migration is applied again the events are back", (await page.getByRole("list", { name: "Audit events" }).getByRole("listitem").count()) > 0);
  t.check("applying the migration again did not touch the recorded history", Number((await q("select count(*) as n from private.admin_audit_log"))[0].n) === totalRows);
} finally {
  await browser.close();
  await cleanup();
  await db.end();
}
process.exit(t.done() ? 0 : 1);
