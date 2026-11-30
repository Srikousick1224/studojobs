// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// Admin review screen: full listing text, automatic red-flag hints, company verification checklist, and the Publish button.
// Creates its own fixtures (names start with "AR ") and removes them at the end.
import pg from "pg";
import { axeViolations, BASE, context, describeViolations, launch, seriousOnly, tracker, watch } from "./helpers.mjs";

const t = tracker();
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
async function cleanup() {
  await q("delete from companies where slug like 'ar-%'"); // cascades listings and verification requests
  await q("delete from auth.users where email like 'ar-%@test.local'");
}
await cleanup();

const employer = async (n) => (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [`ar-${n}@test.local`, JSON.stringify({ role: "employer", full_name: `AR Employer ${n}` })]))[0].id;
const company = async (owner, slug, name, website, about) => (await q("insert into companies (owner_id, name, slug, website, about, verification_status, location) values ($1, $2, $3, $4, $5, 'pending', 'Chennai') returning id", [owner, name, slug, website, about]))[0].id;
const verification = (co, owner, email, reg) => q("insert into company_verifications (company_id, submitted_by, business_email, registration_number, notes) values ($1, $2, $3, $4, 'Please verify us.')", [co, owner, email, reg]);
const listing = async (co, owner, title, summary, level, pay) => (await q(`insert into jobs (company_id, created_by, title, summary, responsibilities, requirements, type, work_mode, employment, level, location, is_paid, pay_min, pay_max, pay_period, status)
  values ($1, $2, $3, $4, $5, $6, $7, 'remote', $8, $9, 'Remote', true, $10, $11, 'month', 'pending_review') returning id`,
  [co, owner, title, summary, ["Answer customer chats", "Update the sheet"], ["Typing speed", "A phone"], level === "entry" ? "job" : "internship", level === "entry" ? "full_time" : "part_time", level, pay[0], pay[1]]))[0].id;

const e1 = await employer("quick"), e2 = await employer("honest");
const c1 = await company(e1, "ar-quick-hire", "AR Quick Hire Co", null, "We hire fast.");
const c2 = await company(e2, "ar-honest-robotics", "AR Honest Robotics", "https://www.ar-honest.example", "We build small warehouse robots in Chennai.");
await verification(c1, e1, "quickhire.ar@gmail.com", null);
await verification(c2, e2, "hr@ar-honest.example", "U72900TN2020PTC123456");
const flaggedId = await listing(c1, e1, "AR Flagged Data Entry", "Pay a registration fee of Rs 500 to confirm your seat. Message us on WhatsApp 9876543210 to start and earn Rs 5000 per day from home.", "entry", [20000, 30000]);
const cleanId = await listing(c2, e2, "AR Python Intern", "Join the robotics software team. You will write Python tests for our fleet dashboard, fix small bugs and demo your work every Friday.", "internship", [10000, 15000]);
t.check("fixtures: 2 listings and 2 verification requests are waiting", (await q("select count(*)::int n from jobs where status='pending_review' and title like 'AR %'"))[0].n === 2 && (await q("select count(*)::int n from company_verifications cv join companies c on c.id=cv.company_id where cv.status='pending' and c.slug like 'ar-%'"))[0].n === 2);

const browser = await launch();
try {
  // ---- what the moderator sees -------------------------------------------------------------------------------
  const ctx = await context(browser, "admin@test.local");
  const page = await ctx.newPage();
  const errs = watch(page);
  await page.goto(`${BASE}/admin/moderation`);
  await page.getByText("AR Flagged Data Entry").first().waitFor({ timeout: 15000 });
  const card = (title) => page.locator("div.rounded-2xl", { hasText: title }).first();

  const flagged = card("AR Flagged Data Entry");
  t.check("flagged listing is badged 'Has red flags'", await flagged.getByText("Has red flags").isVisible());
  t.check("shows 'May ask the student to pay' with the words that triggered it", await flagged.getByText("May ask the student to pay").isVisible() && await flagged.getByText(/registration fee/i).first().isVisible());
  t.check("shows the off-platform contact and too-good-to-be-true hints", await flagged.getByText("Moves the conversation off StudoJob").isVisible() && await flagged.getByText("Too-good-to-be-true wording").isVisible());
  t.check("a flagged listing opens its full text by default", await flagged.locator("details").evaluate((el) => el.open) === true && await flagged.getByText("Answer customer chats").isVisible());
  t.check("the company is marked 'not verified' on the listing", await flagged.getByText("Company not verified").isVisible());

  const clean = card("AR Python Intern");
  t.check("clean listing says no red flags and warns that this is not proof", await clean.getByText(/No automatic red flags found/).isVisible() && await clean.getByText(/does not prove/).isVisible());
  t.check("a clean listing keeps its full text closed until opened", await clean.locator("details").evaluate((el) => el.open) === false);
  await clean.getByText("Read the full listing").click();
  t.check("opening it shows the complete text, pay and the approval note", await clean.getByText("write Python tests for our fleet dashboard", { exact: false }).isVisible() && await clean.getByText("₹10,000", { exact: false }).first().isVisible() && await clean.getByText(/Publishing approves exactly this text/).isVisible());

  const vFlag = card("AR Quick Hire Co").filter({ hasText: "Verification checklist" });
  t.check("free-mail company: 'Business email is on a free mail service' and the domain check fails", await vFlag.getByText("Business email is on a free mail service").isVisible() && await vFlag.getByText(/own domain.*\(Failed, checked by the computer\)/).isVisible());
  t.check("free-mail company: no website is flagged and the three human steps are left to the moderator", await vFlag.getByText("No website given").first().isVisible() && (await vFlag.getByText("(You do this)").count()) === 3);
  const vGood = card("AR Honest Robotics").filter({ hasText: "Verification checklist" });
  t.check("own-domain company: the computer checks pass and nothing is flagged", await vGood.getByText(/own domain.*\(Passed, checked by the computer\)/).isVisible() && await vGood.getByText(/No automatic red flags found/).isVisible());
  t.check("no console errors on the review screen", errs.length === 0, errs.join(" | "));

  // ---- accessibility of the new panels (light, dark, phone), with every listing expanded --------------------
  for (const mode of [{ name: "light", colorScheme: "light", viewport: { width: 1280, height: 900 } }, { name: "dark", colorScheme: "dark", viewport: { width: 1280, height: 900 } }, { name: "phone", colorScheme: "light", viewport: { width: 390, height: 844 } }]) {
    const c = await context(browser, "admin@test.local", { colorScheme: mode.colorScheme, viewport: mode.viewport });
    const p = await c.newPage();
    await p.goto(`${BASE}/admin/moderation`);
    await p.getByText("AR Flagged Data Entry").first().waitFor({ timeout: 15000 });
    await p.$$eval("details", (ds) => ds.forEach((d) => { d.open = true; }));
    const bad = seriousOnly(await axeViolations(p));
    t.check(`accessibility scan (${mode.name}): no serious or critical problems`, bad.length === 0, describeViolations(bad));
    if (mode.name === "phone") {
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      t.check("phone width: no sideways scrolling", !overflow);
    }
    await c.close();
  }

  // ---- decisions still work -----------------------------------------------------------------------------------
  await clean.getByRole("button", { name: "Publish" }).click();
  const until = async (fn, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
  t.check("Publish on the clean listing publishes it", await until(async () => (await q("select status from jobs where id=$1", [cleanId]))[0].status === "published"));
  t.check("the flagged listing stays waiting (nothing was auto-decided)", (await q("select status from jobs where id=$1", [flaggedId]))[0].status === "pending_review");
} finally {
  await browser.close();
  if (!process.env.KEEP_FIXTURES) await cleanup(); // KEEP_FIXTURES=1 leaves the data so you can look at the screen
  await db.end();
}
process.exit(t.done() ? 0 : 1);
