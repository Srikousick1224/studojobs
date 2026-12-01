// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// Admin "Weekly numbers" page (needs migration 014): the page shows what the database computes, saving a week works, the direction
// appears after several weeks, the weekly note can be copied, only admins get in, and a database without 014 gets a clear message.
// Creates its own fixtures (names start with "mx-") and removes them at the end. Refuses to run if saved snapshots already exist,
// because it deletes the snapshots it creates.
import fs from "node:fs";
import pg from "pg";
import { axeViolations, BASE, context, describeViolations, launch, seriousOnly, tracker, watch } from "./helpers.mjs";

const t = tracker();
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const MIGRATION = fs.readFileSync(new URL("../../../supabase/proposed/20261117000014_admin_weekly_metrics.sql", import.meta.url), "utf8");

if (!(await q("select to_regprocedure('public.admin_metrics()') is not null as ok"))[0].ok) { console.log("Migration 014 is not applied to this database: apply it first (bash scripts/dev/up.sh does)."); process.exit(1); }
if ((await q("select count(*)::int n from private.metric_snapshots"))[0].n > 0) { console.log("private.metric_snapshots is not empty: refusing to run, this journey deletes the snapshots it creates."); process.exit(1); }

async function cleanup() {
  await q("delete from private.metric_snapshots");
  await q("delete from companies where slug like 'mx-%'"); // cascades listings, verification requests and review cycles
  await q("delete from auth.users where email like 'mx-%@test.local'");
}
await cleanup();

// ---- fixtures: one listing waiting 30 hours, one company verification waiting 3 days ---------------------------------
const owner = (await q("insert into auth.users (email, raw_user_meta_data) values ('mx-owner@test.local', $1) returning id", [JSON.stringify({ role: "employer", full_name: "MX Owner" })]))[0].id;
const co = (await q("insert into companies (owner_id, name, slug, website, about, verification_status, location) values ($1, 'MX Waiting Co', 'mx-waiting-co', 'https://mx.example', 'We wait.', 'pending', 'Chennai') returning id", [owner]))[0].id;
const job = (await q(`insert into jobs (company_id, created_by, title, summary, responsibilities, requirements, type, work_mode, employment, level, location, is_paid, status)
  values ($1, $2, 'MX Waiting Listing', 'A real beginner friendly role with clear duties and a weekly demo.', $3, $4, 'internship', 'remote', 'part_time', 'internship', 'Remote', false, 'pending_review') returning id`,
  [co, owner, ["Write tests"], ["Python basics"]]))[0].id;
await q("update private.job_review_times set submitted_at = now() - interval '30 hours' where job_id = $1 and decided_at is null", [job]);
await q("insert into company_verifications (company_id, submitted_by, business_email, notes, created_at) values ($1, $2, 'hr@mx.example', 'Please verify.', now() - interval '3 days')", [co, owner]);
t.check("fixtures: the listing opened a review cycle by itself (trigger) and now looks 30 hours old", (await q("select count(*)::int n from private.job_review_times where job_id=$1 and decided_at is null and submitted_at < now() - interval '29 hours'", [job]))[0].n === 1);

const dbNumbers = async () => (await q("select public.admin_metrics() as m"))[0].m;
const money = {
  m1: (v) => (v === null ? "Not measured yet" : `${Number(v).toFixed(1)}%`),
  m2: (v) => String(Math.round(v)), m3: (v) => String(Math.round(v)), m4: (v) => String(Math.round(v)),
  m5: (v) => (v === null ? "Not measured yet" : Number(v).toFixed(1)),
  m6: (v) => (v === null ? "Not measured yet" : Number(v).toFixed(1)),
  m7: (v) => (v === null ? "Not measured yet" : Number(v).toFixed(2)),
};
const until = async (fn, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };

const browser = await launch();
try {
  const ctx = await context(browser, "admin@test.local", { permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  const errs = watch(page);
  await page.goto(`${BASE}/admin/metrics`);
  await page.getByRole("heading", { name: "Weekly numbers", level: 1 }).waitFor({ timeout: 20000 });

  // ---- what the page shows equals what the database computes --------------------------------------------------
  const expected = await dbNumbers();
  const card = (id) => page.locator(`[aria-labelledby="metric-${id}"]`);
  t.check("seven numbered cards are shown", (await page.locator('[aria-labelledby^="metric-m"]').count()) === 7);
  for (const id of ["m1", "m2", "m3", "m4", "m5", "m6", "m7"]) {
    const shown = (await card(id).locator("p").first().innerText()).trim();
    const want = money[id](expected[id].value);
    t.check(`${id}: the page shows the database's number (${want})`, shown.startsWith(want), `page says "${shown}"`);
    t.check(`${id}: a status in words and the goal are shown`, /At goal|Not at goal yet|Not measured yet/.test(await card(id).innerText()) && /goal:/.test(await card(id).innerText()));
  }
  const waiting = await page.locator('[aria-labelledby="waiting-now"]').innerText();
  const waitingListings = Number(/(\d+)\s+listings?\s+waiting/.exec(waiting)?.[1]);
  const oldestHours = Number(/the oldest for ([\d.]+) hours/.exec(waiting)?.[1]);
  t.check("waiting panel: the number of listings waiting equals the database", waitingListings === expected.m6.waiting_now && waitingListings >= 1, waiting.replace(/\s+/g, " "));
  t.check("waiting panel: the oldest wait is about 30 hours and the 24-hour warning is shown", Math.abs(oldestHours - 30) < 0.5 && /24 hours or more/.test(waiting), waiting.replace(/\s+/g, " "));
  t.check("waiting panel: the company verification waiting 3 days is counted", /(\d+)\s+company verifications?\s+waiting/.test(waiting) && /the oldest for 3\.\d days/.test(waiting), waiting.replace(/\s+/g, " "));
  t.check("a link leads to the review queue", await page.getByRole("link", { name: /Open the review queue/ }).isVisible());
  t.check("with nothing saved the page says so and shows no table", await page.getByText(/No weeks are saved yet/).isVisible() && (await page.getByRole("region", { name: /scroll sideways/ }).count()) === 0);
  t.check("no alarm about low replies before any weeks are saved", (await page.getByText(/stayed under 30% for a month/).count()) === 0);

  // ---- saving a week ----------------------------------------------------------------------------------------------
  await page.getByLabel("Note for this week (optional)").fill("Test note one");
  await page.getByRole("button", { name: "Save this week's numbers" }).click();
  await page.getByText("This week's numbers are saved.").waitFor({ timeout: 15000 });
  await page.getByRole("region", { name: /scroll sideways/ }).waitFor({ timeout: 15000 });
  t.check("after saving: one saved week appears with the note", (await page.locator("thead th").count()) === 3 && await page.locator("li", { hasText: "Test note one" }).first().isVisible());
  t.check("with one saved week no direction is claimed", (await page.getByText("Save two or more weeks to see a direction").count()) >= 7);
  t.check("the database holds exactly one snapshot with the note", (await q("select count(*)::int n from private.metric_snapshots where note = 'Test note one'"))[0].n === 1);
  await page.getByLabel("Note for this week (optional)").fill("Second note");
  await page.getByRole("button", { name: "Save this week's numbers" }).click();
  await until(async () => (await q("select note from private.metric_snapshots"))[0]?.note === "Second note");
  t.check("saving again the same day replaces it: still one snapshot, new note", (await q("select count(*)::int n from private.metric_snapshots"))[0].n === 1 && (await q("select note from private.metric_snapshots"))[0].note === "Second note");

  // ---- direction over several weeks ----------------------------------------------------------------------------------
  await q(`insert into private.metric_snapshots (taken_on, numbers)
           select (now() at time zone 'utc')::date - d, jsonb_set(numbers, '{m3,value}', '0')
           from private.metric_snapshots, unnest(array[7, 14]) d where taken_on = (now() at time zone 'utc')::date`);
  await page.reload();
  await page.getByRole("region", { name: /scroll sideways/ }).waitFor();
  const row3 = page.locator("tr", { has: page.getByRole("rowheader", { name: /^3\. Verified employers/ }) });
  t.check("three saved weeks: three date columns", (await page.locator("thead th").count()) === 5);
  t.check("verified employers went from 0 to more: the direction says 'Improving'", (await row3.locator("td").last().innerText()).includes("Improving"), await row3.innerText());

  // ---- the plan's alarm: replies under 30% for a month -------------------------------------------------------------
  await q(`insert into private.metric_snapshots (taken_on, numbers)
           select (now() at time zone 'utc')::date - d, numbers from private.metric_snapshots, unnest(array[21, 28]) d where taken_on = (now() at time zone 'utc')::date`);
  await q("update private.metric_snapshots set numbers = jsonb_set(numbers, '{m1,value}', '20') where taken_on < (now() at time zone 'utc')::date");
  const nowM1 = (await dbNumbers()).m1.value;
  await page.reload();
  await page.getByRole("region", { name: /scroll sideways/ }).waitFor();
  const alarmShown = (await page.getByText(/stayed under 30% for a month/).count()) === 1;
  t.check(`the month-under-30% warning is shown exactly when today's number is missing or under 30 (today: ${nowM1})`, alarmShown === (nowM1 === null || nowM1 < 30));

  // ---- the weekly note can be copied ---------------------------------------------------------------------------------
  await page.getByRole("button", { name: "Copy the note" }).click();
  await page.getByText("Copied.").waitFor({ timeout: 5000 });
  const clip = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n"); // the Windows clipboard stores line breaks as CRLF
  const boxText = await page.locator("#weekly-note-text").inputValue();
  t.check("the copied text is the weekly note, with every metric and the two questions", clip === boxText && /StudoJob weekly note, \d+ \w+ \d{4}/.test(clip) && [1, 2, 3, 4, 5, 6, 7].every((n) => clip.includes(`\n${n}. `)) && /What we learned this week:/.test(clip) && /What we change next week:/.test(clip));
  t.check("no console errors", errs.length === 0, errs.join(" | "));

  // ---- accessibility with real data (light, dark, phone) ------------------------------------------------------------
  for (const mode of [{ name: "light", colorScheme: "light", viewport: { width: 1280, height: 900 } }, { name: "dark", colorScheme: "dark", viewport: { width: 1280, height: 900 } }, { name: "phone", colorScheme: "light", viewport: { width: 390, height: 844 } }]) {
    const c = await context(browser, "admin@test.local", { colorScheme: mode.colorScheme, viewport: mode.viewport });
    const p = await c.newPage();
    await p.goto(`${BASE}/admin/metrics`);
    await p.getByRole("region", { name: /scroll sideways/ }).waitFor({ timeout: 15000 });
    const bad = seriousOnly(await axeViolations(p));
    t.check(`accessibility scan (${mode.name}): no serious or critical problems`, bad.length === 0, describeViolations(bad));
    if (mode.name === "phone") t.check("phone width: the page itself does not scroll sideways", !(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
    await c.close();
  }

  // ---- who may open it ------------------------------------------------------------------------------------------------
  const studentCtx = await context(browser, "student@test.local");
  const sp = await studentCtx.newPage();
  await sp.goto(`${BASE}/admin/metrics`);
  t.check("a student cannot open the page", !sp.url().includes("/admin/metrics") && (await sp.getByRole("heading", { name: "Weekly numbers" }).count()) === 0, sp.url());
  const empCtx = await context(browser, "employer@test.local");
  const ep = await empCtx.newPage();
  await ep.goto(`${BASE}/admin/metrics`);
  t.check("an employer cannot open the page", !ep.url().includes("/admin/metrics") && (await ep.getByRole("heading", { name: "Weekly numbers" }).count()) === 0, ep.url());
  const anonCtx = await context(browser, null);
  const ap = await anonCtx.newPage();
  await ap.goto(`${BASE}/admin/metrics`);
  t.check("a logged-out visitor is sent away", !ap.url().includes("/admin/metrics") && (await ap.getByRole("heading", { name: "Weekly numbers" }).count()) === 0, ap.url());

  // ---- a database without migration 014 gets a clear message instead of an error page ------------------------------------
  try {
    await q("drop function public.admin_metric_history(integer); drop function public.admin_save_metric_snapshot(text); drop function public.admin_metrics();");
    await page.goto(`${BASE}/admin/metrics`);
    await page.getByRole("heading", { name: "Weekly numbers", level: 1 }).waitFor({ timeout: 20000 });
    t.check("without migration 014: a clear message says what is missing, and no number is invented", await page.getByText(/needs database update 014/).isVisible() && (await page.locator('[aria-labelledby^="metric-m"]').count()) === 0);
  } finally {
    await q(MIGRATION); // the migration is written to be applied again safely
  }
  await page.goto(`${BASE}/admin/metrics`);
  await page.getByRole("heading", { name: "Weekly numbers", level: 1 }).waitFor({ timeout: 20000 });
  t.check("after the migration is applied again the numbers are back", (await page.locator('[aria-labelledby^="metric-m"]').count()) === 7);
} finally {
  await browser.close();
  await cleanup();
  await db.end();
}
process.exit(t.done() ? 0 : 1);
