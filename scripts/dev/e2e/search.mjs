// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// Better job search (migration 017) through the REAL /jobs screen in a browser. It checks:
//   - ranking: a title match beats a newer summary-only match; company-name and skill searches work; every word must match
//   - typo tolerance with the "close matches" note; no note for exact results; the empty state for nonsense
//   - filters and paging together with a search; drafts and expired listings never show
//   - hostile input (script tags, SQL text, very long text, other alphabets) is shown as plain text and breaks nothing
//   - the app keeps working when the function is missing (migration not applied yet) and shows a loud error on any OTHER failure
//   - accessibility (axe), a phone-size screen without sideways scrolling, and no console errors
// Creates its own fixtures (e-mail addresses and company slugs start with "sx-") and removes them at the end.
// The database function is always put back, even if the journey fails halfway.
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { axeViolations, BASE, context, describeViolations, launch, seriousOnly, tracker, watch } from "./helpers.mjs";

const t = tracker();
const SUPA = process.env.STANDIN_URL ?? "http://localhost:54331";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const MIGRATION = fs.readFileSync(path.join(process.cwd(), "supabase/proposed/20261124000017_better_job_search.sql"), "utf8");
const SIG = "public.search_jobs(text, text, text, text, boolean, text, integer, integer, integer)";
const reload = () => fetch(`${SUPA}/__reload`).then((r) => r.json());

async function cleanup() {
  await q("delete from companies where slug like 'sx-%'");
  await q("delete from auth.users where email like 'sx-%@test.local'");
}
async function restoreFunction() {
  await db.query(MIGRATION); // create or replace + grants: harmless when it is already there
  await db.query(`grant execute on function ${SIG} to anon, authenticated`);
  await reload();
}

const results = (page) => page.locator('section[aria-label="Results"]');
const titles = (page) => page.$$eval('section[aria-label="Results"] article h3 a', (els) => els.map((e) => e.textContent.trim()));
const textOf = async (locator) => ((await locator.count()) ? locator.first().innerText() : ""); // "" when it is not on the page (no 30-second wait)
const countText = (page) => textOf(results(page).locator("p[aria-live='polite']"));
const noteText = (page) => textOf(page.locator("main [role='status']").filter({ hasText: "close matches" }));
const errorShown = (page) => page.locator("[role='alert']").filter({ hasText: "could not load" }).count().then((n) => n > 0);
async function go(page, params) {
  const sp = new URLSearchParams(params);
  const res = await page.goto(`${BASE}/jobs?${sp.toString()}`, { waitUntil: "networkidle" });
  return res?.status() ?? 0;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

await cleanup();
let browser;
try {
  // ---- fixtures ------------------------------------------------------------------------------------------------------------------
  const mkUser = async (email, name) => {
    const [{ id }] = await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, JSON.stringify({ role: "employer", full_name: name })]);
    await q("update profiles set onboarded_at = now() where id = $1", [id]);
    return id;
  };
  const owner1 = await mkUser("sx-employer1@test.local", "SX one"), owner2 = await mkUser("sx-employer2@test.local", "SX two");
  const mkCompany = async (owner, name, slug) =>
    (await q("insert into companies (owner_id, name, slug, verification_status, location, about) values ($1, $2, $3, 'approved', 'Chennai', 'Fixture company for the search journey.') returning id", [owner, name, slug]))[0].id;
  const co1 = await mkCompany(owner1, "SX Quillon Works", "sx-quillon-works"), co2 = await mkCompany(owner2, "SX Marigold Studio", "sx-marigold-studio");

  await db.query("begin");
  await db.query("set local session_replication_role = replica"); // operator-made fixtures: the moderation rules are not what this journey is about
  const ins = async (co, owner, title, summary, o = {}) =>
    (await db.query(
      `insert into jobs (company_id, created_by, title, summary, type, work_mode, employment, level, location, is_paid, status, published_at, application_deadline)
       values ($1, $2, $3, $4, $5, $6, 'full_time', $7, 'Chennai', false, $8, now() - ($9 || ' minutes')::interval, $10) returning id`,
      [co, owner, title, summary, o.type ?? "internship", o.mode ?? "remote", o.level ?? "internship", o.status ?? "published", String(o.minutes ?? 10), o.deadline ?? null])).rows[0].id;
  await ins(co1, owner1, "Kestrel Analytics Intern", "Build small dashboards for the weather team.", { minutes: 48 * 60 });
  await ins(co1, owner1, "Junior Data Helper", "Support the kestrel research group with spreadsheets every week.", { type: "job", mode: "onsite", level: "entry", minutes: 60 });
  const C = await ins(co2, owner2, "Brand Illustrator", "Create friendly artwork and icons for the app.", { type: "freelance", mode: "hybrid", level: "entry", minutes: 120 });
  await ins(co1, owner1, "Kestrel Secret Draft", "This draft is not public at all.", { status: "draft" });
  await ins(co1, owner1, "Kestrel Expired Role", "The deadline for this listing has passed.", { deadline: "2020-01-01T00:00:00Z" });
  await db.query("insert into job_skills (job_id, skill_id) select $1, id from skills where name = 'Figma'", [C]);
  await db.query(
    `insert into jobs (company_id, created_by, title, summary, type, work_mode, employment, level, location, is_paid, status, published_at)
     select $1, $2, 'Sxpage Intern ' || g, 'Fixture listing for paging.', 'internship', 'remote', 'full_time', 'internship', 'Chennai', false, 'published', now() - (g || ' minutes')::interval
     from generate_series(1, 30) g`, [co1, owner1]);
  await db.query("commit");
  t.check("fixtures: the search function is installed and 33 fixture listings are published", (await q("select to_regprocedure($1) is not null as f", [SIG]))[0].f && (await q("select count(*)::int n from jobs where company_id in ($1, $2) and status = 'published' and (application_deadline is null or application_deadline > now())", [co1, co2]))[0].n === 33);
  await reload();

  browser = await launch();
  const ctx = await context(browser);
  const page = await ctx.newPage();
  const errors = watch(page);
  let dialogs = 0;
  page.on("dialog", async (d) => { dialogs++; await d.dismiss(); });

  // ---- ranking ----------------------------------------------------------------------------------------------------------------------
  t.check("exact search: the page loads", (await go(page, { q: "kestrel" })) === 200);
  const rank = await titles(page);
  t.check("ranking: the title match comes first even though the summary match is NEWER (the old search would show the newer one first)", same(rank, ["Kestrel Analytics Intern", "Junior Data Helper"]), JSON.stringify(rank));
  t.check("a draft and an expired listing are never shown", !rank.some((x) => /Secret Draft|Expired Role/.test(x)));
  t.check("the count says 2 opportunities", /^2 opportunities/.test((await countText(page)).trim()), await countText(page));
  t.check("exact results carry no 'close matches' note", (await noteText(page)) === "");

  await go(page, { q: "marigold" });
  t.check("company name search finds a listing whose own text never mentions the company", same(await titles(page), ["Brand Illustrator"]));
  await go(page, { q: "figma" });
  t.check("skill search finds a listing by its skill tag", (await titles(page)).includes("Brand Illustrator"));
  await go(page, { q: "figma marigold" });
  t.check("every word must match: skill + company together find exactly that listing", same(await titles(page), ["Brand Illustrator"]));
  await go(page, { q: "kestrel -analytics" });
  t.check("search syntax works: a minus word excludes", same(await titles(page), ["Junior Data Helper"]));

  // ---- typo tolerance and the empty state ---------------------------------------------------------------------------------------
  await go(page, { q: "kestrle" });
  t.check("typo: close matches are found", same(await titles(page), ["Kestrel Analytics Intern"]), JSON.stringify(await titles(page))); // typo matching reads titles, company names and skills, not summaries
  t.check("typo: the note names what was typed and says these are close matches", (await noteText(page)).includes("No exact matches for “kestrle”. Showing close matches."), await noteText(page));
  await go(page, { q: "marigld" });
  t.check("typo: a company name is corrected too", same(await titles(page), ["Brand Illustrator"]) && (await noteText(page)) !== "");
  await go(page, { q: "zzzzqqxx" });
  t.check("nonsense: the empty state shows, with no note and no error", (await titles(page)).length === 0 && (await results(page).innerText()).includes("Nothing matches yet") && (await noteText(page)) === "" && !(await errorShown(page)));
  t.check("nonsense: the count says 0", /^0 opportunities/.test((await countText(page)).trim()), await countText(page));

  // ---- filters and paging together with a search --------------------------------------------------------------------------------
  await go(page, { q: "kestrel", mode: "onsite" });
  t.check("filter: work mode", same(await titles(page), ["Junior Data Helper"]));
  await go(page, { q: "kestrel", type: "internship" });
  t.check("filter: type", same(await titles(page), ["Kestrel Analytics Intern"]));
  await go(page, { q: "kestrel", level: "entry" });
  t.check("filter: level", same(await titles(page), ["Junior Data Helper"]));
  await go(page, { q: "kestrel", paid: "1" });
  t.check("filter: paid only (none of the fixtures is paid)", (await titles(page)).length === 0);
  await go(page, { q: "kestrle", mode: "remote" });
  t.check("filter + typo together", same(await titles(page), ["Kestrel Analytics Intern"]) && (await noteText(page)) !== "");

  await go(page, { q: "sxpage" });
  const p1 = await titles(page);
  t.check("paging: page 1 has 12 results, newest first, and says 30 opportunities, page 1 of 3", p1.length === 12 && p1[0] === "Sxpage Intern 1" && p1[11] === "Sxpage Intern 12" && /^30 opportunities/.test((await countText(page)).trim()) && (await page.locator("nav[aria-label='Pagination']").innerText()).includes("Page 1 of 3"), `${p1.length} ${p1[0]}`);
  await page.locator("nav[aria-label='Pagination'] a", { hasText: "Next" }).click();
  await page.waitForURL(/page=2/);
  const p2 = await titles(page);
  t.check("paging: Next goes to page 2 with the next 12, no overlap", p2.length === 12 && p2[0] === "Sxpage Intern 13" && !p2.some((x) => p1.includes(x)), `${p2.length} ${p2[0]}`);
  await go(page, { q: "sxpage", page: "3" });
  const p3 = await titles(page);
  t.check("paging: page 3 has the last 6", p3.length === 6 && p3[5] === "Sxpage Intern 30", `${p3.length}`);
  t.check("paging: a page past the end still loads, with a way back", (await go(page, { q: "sxpage", page: "9" })) === 200 && (await page.locator("nav[aria-label='Pagination'] a", { hasText: "Previous" }).count()) === 1);

  // ---- hostile or odd input -----------------------------------------------------------------------------------------------------
  const jobsBefore = (await q("select count(*)::int n from jobs"))[0].n;
  const hostile = ["<script>window.__xss=1</script>", "\"><img src=x onerror=\"window.__xss=2\">", "'; drop table jobs; --", "%", "_____", "\\", "பைதான் 🐍 पायथन", "- & | ! ( ) :*"];
  for (const h of hostile) {
    const status = await go(page, { q: h });
    const inputValue = await page.locator("#q").inputValue();
    t.check(`odd input ${JSON.stringify(h).slice(0, 40)}: page loads, nothing breaks, shown as plain text`, status === 200 && !(await errorShown(page)) && inputValue === h, `status ${status}, input ${JSON.stringify(inputValue).slice(0, 40)}`);
  }
  t.check("no script from a search ever ran, and no dialog opened", (await page.evaluate(() => window.__xss)) === undefined && dialogs === 0);
  t.check("SQL text in a search changed nothing", (await q("select count(*)::int n from jobs"))[0].n === jobsBefore);
  t.check("a 5000-letter search loads without an error", (await go(page, { q: "k".repeat(5000) })) === 200 && !(await errorShown(page)));

  // ---- a signed-in student sees the same ranking -----------------------------------------------------------------------------------
  const studentCtx = await context(browser, "student@test.local");
  const sp = await studentCtx.newPage();
  await go(sp, { q: "kestrel" });
  t.check("signed in as a student: same ranking, and save buttons are there", same(await titles(sp), ["Kestrel Analytics Intern", "Junior Data Helper"]) && (await sp.locator("section[aria-label='Results'] article button").count()) >= 2);
  await studentCtx.close();

  // ---- accessibility and a phone-size screen ------------------------------------------------------------------------------------------
  await go(page, { q: "kestrle" });
  const serious = seriousOnly(await axeViolations(page));
  t.check("accessibility: no serious or critical problems on a results page with the close-matches note", serious.length === 0, describeViolations(serious));
  const phone = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const pp = await phone.newPage();
  await go(pp, { q: "kestrle" });
  t.check("phone screen: no sideways scrolling and the note is visible", (await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)) && (await pp.locator("main [role='status']").filter({ hasText: "close matches" }).first().isVisible()));
  await phone.close();
  t.check("no console errors or failed page loads during all of the above", errors.length === 0, errors.slice(0, 3).join(" | "));

  // ---- the function is missing: the old search takes over (a database where migration 017 has not been applied yet) ---------------------
  await db.query(`drop function ${SIG}`);
  await reload();
  t.check("control: the function really is gone", (await q("select to_regprocedure($1) is null as gone", [SIG]))[0].gone);
  await go(page, { q: "kestrel" });
  const old = await titles(page);
  t.check("fallback: the search still works with no error shown", !(await errorShown(page)) && old.length === 2, JSON.stringify(old));
  t.check("fallback: it is the OLD search (newest first), which proves the ranked search was the one in use before", same(old, ["Junior Data Helper", "Kestrel Analytics Intern"]), JSON.stringify(old));
  await go(page, { q: "marigold" });
  t.check("fallback: the old search does not know company names (the new one did)", (await titles(page)).length === 0 && !(await errorShown(page)));
  await go(page, { q: "kestrle" });
  t.check("fallback: no typo tolerance and no false note, and still no error", (await titles(page)).length === 0 && (await noteText(page)) === "" && !(await errorShown(page)));
  await go(page, { q: "kestrel", mode: "onsite" });
  t.check("fallback: filters still work", same(await titles(page), ["Junior Data Helper"]));
  await go(page, {});
  t.check("fallback: browsing with no search words is unaffected", (await titles(page)).length === 12);

  // ---- put the function back: the ranked search returns -------------------------------------------------------------------------------
  await restoreFunction();
  await go(page, { q: "kestrel" });
  t.check("function restored: the ranked order is back", same(await titles(page), ["Kestrel Analytics Intern", "Junior Data Helper"]));

  // ---- a failure that is NOT 'missing' must be loud, not hidden --------------------------------------------------------------------------
  await db.query(`revoke execute on function ${SIG} from anon, authenticated`);
  await go(page, { q: "kestrel" });
  t.check("any other failure (here: permission denied) shows the error message and no listings", (await errorShown(page)) && (await titles(page)).length === 0);
  await db.query(`grant execute on function ${SIG} to anon, authenticated`);
  await go(page, { q: "kestrel" });
  t.check("permission restored: results are back and the error is gone", (await titles(page)).length === 2 && !(await errorShown(page)));
  await ctx.close();
} catch (e) {
  t.check("the journey ran to the end without crashing", false, String(e?.message ?? e).slice(0, 300));
} finally {
  try { await db.query("rollback"); } catch { /* no open transaction */ }
  try { await restoreFunction(); } catch (e) { console.log("could not restore the function:", e.message); }
  await browser?.close();
  await cleanup();
  await db.end();
}
process.exit(t.done() ? 0 : 1);
