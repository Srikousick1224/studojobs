// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// The whole marketplace loop through the REAL screens, one story from start to finish. This is journey 3 of the six "must never break"
// journeys in the plan (an employer registers a company and posts a role) plus the steps that follow it, so it is also the rehearsal
// of the Stage 1 exit test ("one real job is live, a real student applies, a real employer sees it"):
//   1  an employer signs up with the register form and confirms the e-mail link
//   2  posting is blocked until a company exists
//   3  the employer saves the company, asks for verification, and posts a role (a bad form is refused first)
//   4  the role waits for review and is invisible to the public
//   5  an admin approves the company and publishes the role on the moderation screen
//   6  a visitor finds the role in search; a student applies
//   7  the employer sees the applicant and moves them to "in review" and "shortlisted"; the student sees both answers
// Nothing is created by SQL except the clean-up. The seeded student (student@test.local) and admin (admin@test.local) are used.
import pg from "pg";
import { axeViolations, BASE, context, describeViolations, launch, seriousOnly, tracker, watch } from "./helpers.mjs";

const t = tracker();
const STANDIN = "http://localhost:54331";
const PASSWORD = "Sup3rSecret99";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return false; };

const STARTED = new Date();
const EMPLOYER_EMAIL = `mk-${Date.now()}@test.local`;
const COMPANY = "MK Zephyr Robotics"; // the slug becomes mk-zephyr-robotics, which is what the clean-up looks for
const TITLE = "Zephyr Python Intern";
const STUDENT = "student@test.local";

const mailFor = async (email) => (await (await fetch(`${STANDIN}/__mail?to=${encodeURIComponent(email)}`)).json()).messages;
const liveLink = async (email) => { const live = (await mailFor(email)).filter((m) => !m.used); return live.length ? live[live.length - 1].link : null; };
const jobRow = async () => (await q("select j.*, c.slug as company_slug from jobs j join companies c on c.id = j.company_id where c.slug like 'mk-%' and j.title = $1", [TITLE]))[0];
const companyRow = async () => (await q("select c.*, u.email as owner_email from companies c join auth.users u on u.id = c.owner_id where c.slug like 'mk-%'"))[0];

async function cleanup() {
  await q("delete from companies where slug like 'mk-%'"); // takes its listings, verification requests and applications with it
  await q("delete from notifications where user_id = (select id from auth.users where email = $1) and created_at >= $2", [STUDENT, STARTED]);
  await q("delete from auth.users where email like 'mk-%@test.local'");
}
await cleanup();

const browser = await launch();
let broken = false;
/** One step of the story. A step that throws is a failed check, and the steps that depend on it are reported as failed, never skipped silently. */
async function step(name, fn) {
  if (broken) { t.check(`${name} (not run: an earlier step failed)`, false); return; }
  try { await fn(); } catch (e) { broken = true; t.check(`${name} (crashed)`, false, String(e?.message ?? e).split("\n")[0]); }
}

try {
  const ectx = await context(browser, null);
  const ep = await ectx.newPage();
  const eErrs = watch(ep);

  await step("1. the employer signs up and confirms the e-mail link", async () => {
    await ep.goto(`${BASE}/register`);
    await ep.getByLabel("Full name").waitFor({ timeout: 20000 });
    await ep.locator('label:has(input[name="accountType"][value="employer"])').click();
    await ep.getByLabel("Full name").fill("Ravi Menon");
    await ep.getByLabel(/^(Work email|Email)$/).fill(EMPLOYER_EMAIL);
    await ep.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await ep.getByLabel("Confirm password").fill(PASSWORD);
    await ep.getByRole("button", { name: "Create account" }).click();
    await ep.getByRole("heading", { name: "Check your inbox" }).waitFor({ timeout: 20000 });
    const link = await liveLink(EMPLOYER_EMAIL);
    t.check("the confirmation e-mail arrived", Boolean(link));
    await ep.goto(link);
    await ep.getByRole("link", { name: "Go to your dashboard" }).click();
    await ep.waitForURL(/\/employer$/, { timeout: 20000 });
    t.check("the employer lands in the employer area", new URL(ep.url()).pathname === "/employer", ep.url());
  });

  await step("2. posting is blocked until a company exists", async () => {
    await ep.goto(`${BASE}/employer/jobs/new`);
    await ep.getByText("Create your company profile before posting a role.").waitFor({ timeout: 15000 });
    t.check("'Post a role' says to create the company first and shows no form", (await ep.getByLabel("Role title").count()) === 0);
  });

  await step("3a. the employer saves the company profile", async () => {
    await ep.goto(`${BASE}/employer/company`);
    await ep.getByLabel("Company name").waitFor({ timeout: 15000 });
    await ep.getByLabel("Company name").fill(COMPANY);
    await ep.getByLabel("Industry").fill("Robotics");
    await ep.getByLabel("Company size").selectOption("11-50");
    await ep.getByLabel("Head office location").fill("Chennai");
    await ep.getByLabel("Website (optional)").fill("https://www.mk-zephyr.example");
    await ep.getByLabel("About the company").fill("We build small warehouse robots in Chennai and teach our interns to test the software that drives them.");
    await ep.getByRole("button", { name: "Save company" }).click();
    const saved = await until(async () => Boolean(await companyRow()));
    t.check("the company is stored for this employer", saved);
    const c = await companyRow();
    t.check("it starts as 'pending' verification, with the details typed in", c?.verification_status === "pending" && c?.name === COMPANY && c?.owner_email === EMPLOYER_EMAIL && c?.location === "Chennai" && c?.size_range === "11-50", JSON.stringify(c));
  });

  await step("3b. the employer asks for verification", async () => {
    await ep.goto(`${BASE}/employer/company`);
    await ep.getByLabel("Business email").waitFor({ timeout: 15000 });
    await ep.getByLabel("Business email").fill("hr@mk-zephyr.example");
    await ep.getByLabel("Company registration number (optional)").fill("U72900TN2021PTC654321");
    await ep.getByLabel("Notes for the reviewer (optional)").fill("Our website and this mailbox share a domain.");
    await ep.getByRole("button", { name: "Send verification request" }).click();
    const sent = await until(async () => (await q("select count(*)::int n from company_verifications cv join companies c on c.id = cv.company_id where c.slug like 'mk-%' and cv.status = 'pending'"))[0].n === 1);
    t.check("one pending verification request is stored", sent);
    await ep.goto(`${BASE}/employer/company`);
    await ep.getByText(/waiting for an admin/i).waitFor({ timeout: 15000 });
    t.check("the page says the request is waiting and offers no second request", (await ep.getByRole("button", { name: "Send verification request" }).count()) === 0);
  });

  await step("3c. a bad role form is refused, then the role is posted", async () => {
    await ep.goto(`${BASE}/employer/jobs/new`);
    await ep.getByLabel("Role title").waitFor({ timeout: 15000 });
    await ep.getByRole("button", { name: /^(Save and )?publish$/i }).click();
    await sleep(800);
    t.check("an empty form is refused on the page and nothing is stored", new URL(ep.url()).pathname === "/employer/jobs/new" && (await q("select count(*)::int n from jobs j join companies c on c.id = j.company_id where c.slug like 'mk-%'"))[0].n === 0);

    await ep.getByLabel("Role title").fill(TITLE);
    await ep.getByLabel("Type", { exact: true }).selectOption("internship");
    await ep.getByLabel("Experience level").selectOption("internship");
    await ep.getByLabel("Work mode").selectOption("hybrid");
    await ep.getByLabel("Hours", { exact: true }).selectOption("part_time");
    await ep.getByLabel("Location", { exact: true }).fill("Chennai");
    await ep.getByLabel("Category").selectOption({ index: 1 });
    await ep.getByLabel("This role is paid").check();
    await ep.getByLabel("Minimum (₹)").fill("8000");
    await ep.getByLabel("Maximum (₹)").fill("12000");
    await ep.getByLabel("Per", { exact: true }).selectOption("month");
    await ep.getByLabel("Summary").fill("Write Python tests for the dashboard that tracks our robot fleet, fix small bugs and show your work to the team every Friday.");
    await ep.getByLabel("What you will do").fill("Write automated tests\nFix small bugs\nDemo your work on Fridays");
    await ep.getByLabel("What we are looking for").fill("Basic Python\nCurious about robots");
    await ep.getByRole("button", { name: /^(Save and )?publish$/i }).click();
    await ep.waitForURL(/\/employer\/jobs$/, { timeout: 20000 });
    const j = await jobRow();
    t.check("the role is stored with what was typed (paid internship, hybrid, part-time, 8000-12000 a month)",
      j?.type === "internship" && j?.level === "internship" && j?.work_mode === "hybrid" && j?.employment === "part_time" && j?.is_paid === true && Number(j?.pay_min) === 8000 && Number(j?.pay_max) === 12000 && j?.pay_period === "month" && j?.category_id !== null, JSON.stringify({ type: j?.type, level: j?.level, work_mode: j?.work_mode, employment: j?.employment, is_paid: j?.is_paid, pay_min: j?.pay_min, pay_max: j?.pay_max, pay_period: j?.pay_period, category_id: j?.category_id }));
    t.check("it waits for review because the company is not verified yet", j?.status === "pending_review", j?.status);
    await ep.getByText("Waiting for review").first().waitFor({ timeout: 15000 });
    t.check("'My roles' shows it as 'Waiting for review'", (await ep.getByText(TITLE).count()) >= 1);
  });

  await step("4. before approval the role is invisible to the public", async () => {
    const j = await jobRow();
    const gctx = await context(browser, null);
    const gp = await gctx.newPage();
    await gp.goto(`${BASE}/jobs?q=Zephyr`);
    await gp.getByRole("heading", { name: /roles|jobs|internships/i }).first().waitFor({ timeout: 15000 }).catch(() => {});
    await sleep(500);
    t.check("search does not list it", (await gp.getByText(TITLE).count()) === 0);
    await gp.goto(`${BASE}/jobs/${j.id}`);
    await gp.waitForLoadState("networkidle").catch(() => {});
    // The page streams, so the HTTP status is already 200 when "not found" is decided; what counts is what the visitor gets to see.
    const robots = await gp.locator('meta[name="robots"]').evaluateAll((els) => els.map((e) => e.getAttribute("content")).join(" | "));
    t.check("its own page says 'not found' to a visitor, shows nothing of the listing, and is marked noindex",
      /not found/i.test(await gp.title()) && !(await gp.locator("body").innerText()).includes(TITLE) && /noindex/.test(robots), `title=${await gp.title()} robots=${robots}`);
    await gctx.close();
  });

  await step("5. the admin approves the company and publishes the role", async () => {
    const actx = await context(browser, "admin@test.local");
    const ap = await actx.newPage();
    const aErrs = watch(ap);
    await ap.goto(`${BASE}/admin/moderation`);
    const card = (text) => ap.locator("div.rounded-2xl", { hasText: text }).first();
    await card(COMPANY).filter({ hasText: "Verification checklist" }).waitFor({ timeout: 20000 });
    t.check("the moderation screen shows the employer's verification request with the company's details", (await card(COMPANY).getByText("hr@mk-zephyr.example").count()) >= 1);
    await card(COMPANY).filter({ hasText: "Verification checklist" }).getByRole("button", { name: "Approve" }).click();
    t.check("Approve makes the company 'approved'", await until(async () => (await companyRow())?.verification_status === "approved"));
    await card(TITLE).waitFor({ timeout: 20000 });
    await card(TITLE).getByRole("button", { name: "Publish" }).click();
    t.check("Publish makes the role 'published'", await until(async () => (await jobRow())?.status === "published"));
    const j = await jobRow();
    t.check("the role has a publish time", Boolean(j?.published_at));
    t.check("the admin screen showed no console errors", aErrs.length === 0, aErrs.join(" | "));
    await actx.close();
  });

  await step("6a. a visitor finds the role in search and opens it", async () => {
    const j = await jobRow();
    const gctx = await context(browser, null);
    const gp = await gctx.newPage();
    await gp.goto(`${BASE}/jobs?q=Zephyr`);
    const link = gp.getByRole("link", { name: TITLE }).first();
    await link.waitFor({ timeout: 20000 });
    t.check("search lists the role, with the verified-employer mark", (await gp.locator("article", { hasText: TITLE }).getByLabel("Verified employer").count()) === 1);
    await link.click();
    await gp.waitForURL(new RegExp(`/jobs/${j.id}`), { timeout: 15000 });
    await gp.getByRole("heading", { name: TITLE }).waitFor({ timeout: 15000 });
    t.check("its own page shows the company and the pay", (await gp.getByText(COMPANY).count()) >= 1 && /8,000/.test(await gp.locator("body").innerText()));
    await gctx.close();
  });

  await step("6b. a student applies", async () => {
    const j = await jobRow();
    const sctx = await context(browser, STUDENT);
    const sp = await sctx.newPage();
    const sErrs = watch(sp);
    await sp.goto(`${BASE}/jobs/${j.id}`);
    await sp.getByLabel("Why are you a good fit? (optional)").waitFor({ timeout: 20000 });
    await sp.getByLabel("Why are you a good fit? (optional)").fill("I enjoy testing small programs and I would like to learn how robot software is checked.");
    await sp.getByRole("button", { name: "Submit application" }).click();
    t.check("the application is stored as 'applied'", await until(async () => (await q("select count(*)::int n from applications a join auth.users u on u.id = a.student_id where a.job_id = $1 and u.email = $2 and a.status = 'applied'", [j.id, STUDENT]))[0].n === 1));
    await sp.goto(`${BASE}/student/applications`);
    await sp.getByText(TITLE).first().waitFor({ timeout: 20000 });
    t.check("the student's application list shows it", (await sp.getByText(TITLE).count()) >= 1);
    t.check("the student's pages showed no console errors", sErrs.length === 0, sErrs.join(" | "));
    await sctx.close();
  });

  await step("7. the employer sees the applicant and answers", async () => {
    const j = await jobRow();
    await ep.goto(`${BASE}/employer/applicants`);
    await ep.getByRole("button", { name: "Mark in review" }).waitFor({ timeout: 20000 });
    // Read the student's CURRENT name: the settings journey renames the seeded student ("Asha Verma" becomes "Asha Kumar") and journeys share one database.
    const [{ name: studentName }] = await q("select p.full_name as name from profiles p join auth.users u on u.id = p.id where u.email = $1", [STUDENT]);
    t.check(`the applicant list shows the student (${studentName}) for this role`, (await ep.getByText(studentName).count()) >= 1 && (await ep.getByText(TITLE).count()) >= 1);
    const bad = seriousOnly(await axeViolations(ep));
    t.check("accessibility scan of the applicants page: no serious or critical problems", bad.length === 0, describeViolations(bad));
    await ep.getByRole("button", { name: "Mark in review" }).click();
    t.check("'Mark in review' moves the application to under_review", await until(async () => (await q("select status from applications where job_id = $1", [j.id]))[0]?.status === "under_review"));
    await ep.goto(`${BASE}/employer/applicants`);
    await ep.getByRole("button", { name: "Shortlist" }).waitFor({ timeout: 20000 });
    await ep.getByRole("button", { name: "Shortlist" }).click();
    t.check("'Shortlist' moves it to shortlisted", await until(async () => (await q("select status from applications where job_id = $1", [j.id]))[0]?.status === "shortlisted"));

    const sctx = await context(browser, STUDENT);
    const sp = await sctx.newPage();
    await sp.goto(`${BASE}/student/applications`);
    await sp.getByText(/Shortlisted/).first().waitFor({ timeout: 20000 });
    t.check("the student sees 'Shortlisted' on the application", (await sp.getByText(/Shortlisted/).count()) >= 1);
    t.check("the student was notified about the decision", (await q("select count(*)::int n from notifications n join auth.users u on u.id = n.user_id where u.email = $1 and n.created_at >= $2", [STUDENT, STARTED]))[0].n >= 1);
    await sctx.close();
  });

  await step("8. the employer's own pages are accessible and error-free", async () => {
    for (const path of ["/employer", "/employer/company", "/employer/jobs/new", "/employer/jobs"]) {
      await ep.goto(`${BASE}${path}`);
      await ep.waitForLoadState("networkidle").catch(() => {});
      const bad = seriousOnly(await axeViolations(ep));
      t.check(`accessibility scan ${path}: no serious or critical problems`, bad.length === 0, describeViolations(bad));
    }
    t.check("no console errors on any employer page", eErrs.length === 0, eErrs.join(" | "));
  });

  await ectx.close();
} finally {
  await browser.close();
  if (!process.env.KEEP_FIXTURES) await cleanup(); // KEEP_FIXTURES=1 leaves the data so you can look at the screens
  await db.end();
}
process.exit(t.done() ? 0 : 1);
