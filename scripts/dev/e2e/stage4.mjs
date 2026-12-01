// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// Browser journey for everything built on 2026-11-29/30: matches your skills, saved searches, résumé builder (incl. paste-to-fill),
// interview prep, PWA files, employer analytics, Tamil/Hindi, featured listings, daily jobs, college dashboards, public API,
// applicants CSV and calendar files. Every new page also gets an axe scan (serious/critical fail) and a console-error check.
// Needs: Postgres on 54329 with `local-db.mjs --proposed --seed`, the stand-in on 54331, the app on 3060.
// Creates its fixtures with the prefix "s4-" (titles, colleges) and removes them at the end.
import pg from "pg";
import { axeViolations, BASE, context, describeViolations, launch, seriousOnly, tracker, watch } from "./helpers.mjs";

const t = tracker();
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const one = async (sql, p = []) => (await q(sql, p))[0];
const STUDENT = "student@test.local", STUDENT2 = "student2@test.local", OFFICER = "employer@test.local", ADMIN = "admin@test.local";
// A normal desktop browser name: the view counter rightly ignores "HeadlessEdg" as a bot.
const REAL_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0";
const idOf = async (email) => (await one("select id from auth.users where email=$1", [email])).id;
const reactJob0 = await one("select j.id, j.title, c.id co, c.owner_id from jobs j join companies c on c.id=j.company_id where j.title like 'Frontend Developer Intern%' and j.status='published' limit 1");
const EMP = (await one("select email from auth.users where id=$1", [reactJob0.owner_id])).email;
const sid = await idOf(STUDENT), empId = reactJob0.owner_id;
const co = reactJob0.co;
const year = new Date().getFullYear();
// Other journeys (settings.mjs) rename the test student, so always use the current name.
const studentName = (await one("select full_name from profiles where id=$1", [sid])).full_name;

async function cleanup() {
  await q("delete from jobs where title like 's4-%'");
  await q("delete from colleges where name like 's4-%'");
  await q("delete from saved_searches where student_id=$1", [sid]);
  await q("delete from resume_drafts where student_id=$1", [sid]);
  await q("delete from interview_prep where student_id=$1", [sid]);
  await q("delete from student_skills where student_id=$1", [sid]);
  await q("delete from job_features");
  await q("delete from interviews where application_id in (select id from applications where student_id=$1)", [sid]); // e8 leaves one upcoming interview behind
}
await cleanup();

// Fixtures: the student lives in Bengaluru, finishes next year and knows React, TypeScript and Git.
await q("update student_profiles set location='Bengaluru', graduation_year=$2, college='RV College of Engineering', degree='B.E. CSE' where profile_id=$1", [sid, year + 1]);
await q("insert into student_skills (student_id, skill_id) select $1, id from skills where name in ('React','TypeScript','Git') on conflict do nothing", [sid]);
const reactJob = reactJob0;

const browser = await launch();
const pages = [];
async function open(email, path, opts = {}) {
  const ctx = await context(browser, email, { userAgent: REAL_UA, ...opts });
  const page = await ctx.newPage();
  const errors = watch(page);
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  pages.push({ path, page, errors, ctx });
  return { page, errors, ctx };
}
async function axe(label, page) {
  const v = seriousOnly(await axeViolations(page));
  t.check(`axe: no serious or critical problem on ${label}`, v.length === 0, describeViolations(v));
}

try {
  // 1. Matches your skills
  {
    const { page, errors } = await open(STUDENT, "/student");
    const why = page.locator("details summary", { hasText: "Why this match?" }).first();
    t.check("1 dashboard shows 'Why this match?' with a score", (await why.count()) > 0 && /\d+% match/.test(await why.innerText()));
    await why.click();
    const box = page.locator("details[open]").first();
    t.check("1 the reasons name the matching skills and say it is not AI", /skills it asks for/.test(await box.innerText()) && /not by AI/.test(await box.innerText()));
    t.check("1 the React listing is recommended", (await page.locator("article h3", { hasText: "Frontend Developer Intern" }).count()) > 0);
    t.check("1 no console errors", errors.length === 0, errors.join(" | "));
  }

  // 2. Saved searches
  {
    const { page, errors } = await open(STUDENT, "/jobs?q=intern&mode=remote");
    await page.fill("#save-name", "Remote internships");
    await Promise.all([page.waitForURL(/\/student\/searches\?msg=saved/), page.getByRole("button", { name: "Save search" }).click()]);
    await page.getByText("Remote internships").first().waitFor({ timeout: 15000 }).catch(() => {});
    t.check("2 saving a search lands on Saved searches with a message", (await page.getByText("Search saved.").count()) > 0);
    t.check("2 the saved search is listed with its filters", (await page.getByText("Remote internships").count()) > 0 && (await page.getByText("“intern” · Remote").count()) > 0);
    await axe("/student/searches", page);
    await q(`insert into jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status,published_at)
             values ($1,$2,'s4-New remote intern role','A real beginner friendly role with clear duties.','internship','remote','full_time','internship','Remote (India)',false,'published', now() + interval '1 second')`, [co, empId]);
    await page.waitForTimeout(1200);
    await page.goto(BASE + "/student/searches", { waitUntil: "networkidle" });
    t.check("2 a new matching listing shows as '1 new'", (await page.getByText("1 new").count()) > 0);
    const dash = await open(STUDENT, "/student");
    t.check("2 the dashboard card shows the new listing", /1 new across your 1 saved search/.test(await dash.page.locator("main").innerText()));
    await Promise.all([page.waitForURL(/\/jobs\?q=intern&mode=remote/), page.getByRole("button", { name: "Open" }).click()]);
    await page.locator("article h3", { hasText: "s4-New remote intern role" }).first().waitFor({ timeout: 15000 }).catch(() => {});
    t.check("2 Open runs the search on Find jobs", (await page.locator("article h3", { hasText: "s4-New remote intern role" }).count()) > 0);
    await page.goto(BASE + "/student/searches", { waitUntil: "networkidle" });
    t.check("2 after opening, the badge is gone", (await page.getByText("1 new").count()) === 0);
    t.check("2 no console errors", errors.length === 0, errors.join(" | "));
  }

  // 3. Résumé builder + paste-to-fill
  {
    const { page, errors } = await open(STUDENT, "/student/resume");
    t.check("3 the builder starts from the profile", (await page.locator("#resume-paper").innerText()).includes("RV College of Engineering"));
    await page.getByText("Fill from my old résumé (optional)").click();
    await page.getByLabel("Paste your old résumé text").fill("Asha Verma\nasha@example.com | +91 98765 43210 | github.com/ashav\nProjects\nStudyBot\n- Built a chatbot that answers 200 FAQs\nWeather app\n- Made a React app used by 30 classmates\nSkills: React, SQL, Python, Git, Figma");
    await page.getByRole("button", { name: "Fill empty parts" }).click();
    t.check("3 paste-to-fill reports what it filled", /Filled \d+ empty/.test(await page.getByRole("status").first().innerText()));
    t.check("3 the preview now shows the pasted projects", (await page.locator("#resume-paper").innerText()).includes("StudyBot"));
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.getByText("Draft saved.").waitFor({ timeout: 10000 }).catch(() => {});
    t.check("3 the draft is saved in the database", !!(await one("select 1 ok from resume_drafts where student_id=$1 and data->>'phone' like '+91%'", [sid])));
    await page.reload({ waitUntil: "networkidle" });
    t.check("3 after reload the saved draft comes back", (await page.locator("#resume-paper").innerText()).includes("StudyBot"));
    await axe("/student/resume", page);
    t.check("3 no console errors", errors.length === 0, errors.join(" | "));
  }

  // 4. Interview prep
  let interviewId;
  {
    const app = await one("insert into applications (job_id, student_id, status) values ($1,$2,'interview_scheduled') on conflict (job_id, student_id) do update set status='interview_scheduled' returning id", [reactJob.id, sid]);
    interviewId = (await one("insert into interviews (application_id, scheduled_by, scheduled_at, duration_minutes, mode, meeting_link) values ($1,$2, now() + interval '2 days', 30, 'video', 'https://meet.example.com/s4') returning id", [app.id, empId])).id;
    const { page, errors } = await open(STUDENT, "/student/interview-prep");
    t.check("4 the upcoming interview has a checklist", (await page.getByRole("heading", { name: /Frontend Developer Intern/ }).count()) > 0);
    await page.getByLabel("Test camera, microphone and internet").check();
    await page.waitForTimeout(1500);
    t.check("4 a tick is saved", !!(await one("select 1 ok from interview_prep where student_id=$1 and key=$2 and data->'ticks' ? 'av'", [sid, `checklist:${interviewId}`])));
    await page.getByLabel("Your answer").fill("During my second year I led a team of four to build a quiz app. I planned the tasks and wrote the backend. As a result 120 students used it in the first week and we cut grading time by half for our teacher.");
    t.check("4 rule feedback appears (not AI)", /not AI/.test(await page.locator("[aria-live='polite']").first().innerText()));
    await page.getByRole("button", { name: "Save answer" }).click();
    await page.getByText("Answer saved.").waitFor({ timeout: 10000 }).catch(() => {});
    t.check("4 the answer is saved privately", !!(await one("select 1 ok from interview_prep where student_id=$1 and key like 'answer:%'", [sid])));
    await axe("/student/interview-prep", page);
    t.check("4 no console errors", errors.length === 0, errors.join(" | "));
  }

  // 5. PWA files
  {
    const m = await fetch(BASE + "/manifest.webmanifest");
    t.check("5 the manifest is served", m.status === 200 && (await m.json()).short_name === "StudoJob");
    const sw = await fetch(BASE + "/sw.js");
    t.check("5 sw.js is never cached", sw.status === 200 && /no-store/.test(sw.headers.get("cache-control") ?? ""));
    const icon = await fetch(BASE + "/icons/icon-192.png");
    t.check("5 the icon is a PNG", icon.status === 200 && /image\/png/.test(icon.headers.get("content-type") ?? ""));
    const { page } = await open(null, "/offline");
    t.check("5 the offline page shows", (await page.getByRole("heading", { name: "You are offline" }).count()) === 1);
    await axe("/offline", page);
  }

  // 6. Employer analytics (+ view counting)
  {
    const before = (await one("select coalesce(sum(views),0)::int n from job_view_days where job_id=$1", [reactJob.id])).n;
    // Each run is a new visitor address: the counter allows one view per address per listing per 30 minutes.
    const visitor = await open(null, `/jobs/${reactJob.id}`, { extraHTTPHeaders: { "x-forwarded-for": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` } });
    await visitor.page.waitForTimeout(2500);
    const after = (await one("select coalesce(sum(views),0)::int n from job_view_days where job_id=$1", [reactJob.id])).n;
    t.check("6 a visitor's view is counted once", after === before + 1, `${before} -> ${after}`);
    await visitor.page.reload({ waitUntil: "networkidle" });
    await visitor.page.waitForTimeout(2000);
    t.check("6 reloading in the same tab does not count again", (await one("select coalesce(sum(views),0)::int n from job_view_days where job_id=$1", [reactJob.id])).n === after);
    const { page, errors } = await open(EMP, "/employer/analytics");
    t.check("6 analytics lists the employer's listing", (await page.locator("table").innerText()).includes("Frontend Developer Intern"));
    t.check("6 the views card shows a number", /\d/.test(await page.getByText("Views (30 days)").locator("..").innerText()));
    await axe("/employer/analytics", page);
    const mine = await open(EMP, "/employer/jobs");
    const foreign = await one("select title from jobs where status='published' and company_id <> $1 limit 1", [co]);
    t.check("6 My jobs no longer shows other companies' listings", !(await mine.page.locator("main").innerText()).includes(foreign.title));
    t.check("6 no console errors", errors.length === 0, errors.join(" | "));
  }

  // 7. Tamil and Hindi
  {
    const ctxOpts = {};
    const { page, ctx, errors } = await open(null, "/jobs", ctxOpts);
    await ctx.addCookies([{ name: "studojob-lang", value: "ta", url: BASE }]);
    await page.goto(BASE + "/jobs", { waitUntil: "networkidle" });
    await page.waitForFunction(() => { const h = document.querySelectorAll("h1"); return h.length === 1 && h[0].innerText !== "Find your next opportunity"; }, null, { timeout: 15000 }).catch(() => {}); // English placeholder is replaced by Tamil
    t.check("7 Tamil: the Find jobs title is in Tamil", (await page.locator("h1").innerText()).includes("வாய்ப்பை"));
    await page.waitForFunction(() => document.documentElement.lang === "ta-IN", null, { timeout: 15000 }).catch(() => {}); // set after hydration
    t.check("7 Tamil: <html lang> is ta-IN", (await page.evaluate(() => document.documentElement.lang)) === "ta-IN");
    await axe("/jobs (Tamil)", page);
    await page.setViewportSize({ width: 375, height: 800 });
    t.check("7 Tamil at phone width: no sideways scrolling", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await page.setViewportSize({ width: 1280, height: 900 });
    // Tamil/Hindi below 1536 px: the language menu is inside the ☰ menu (the full header wrapped at 1280 px)
    await page.locator("button[aria-controls=mobile-menu]").click();
    t.check("7 Tamil at 1280 px uses the ☰ menu, so nothing wraps", await page.locator("nav[aria-label=Main]").isHidden());
    const sel = page.locator("#mobile-menu select");
    await sel.selectOption("hi");
    await page.waitForTimeout(2500);
    t.check("7 switching to Hindi works", (await page.locator("h1").innerText()).includes("अवसर"));
    t.check("7 no console errors", errors.length === 0, errors.join(" | "));
  }

  // 8. Featured listings + daily jobs (admin)
  {
    const { page, errors } = await open(ADMIN, "/admin/featured");
    await page.locator("select[name=jobId]").selectOption(reactJob.id);
    await page.fill("input[name=note]", "s4 test invoice");
    await Promise.all([page.waitForURL(/msg=featured/), page.getByRole("button", { name: "Feature" }).click()]);
    t.check("8 the admin features a listing", (await page.getByText("Listing featured.").count()) === 1 && (await page.getByText("s4 test invoice").count()) > 0);
    await axe("/admin/featured", page);
    const v = await open(null, "/jobs");
    const strip = v.page.locator("section[aria-label='Featured listings']");
    t.check("8 visitors see a clearly labelled Featured strip", (await strip.count()) === 1 && /paid promotion/.test(await strip.innerText()) && (await strip.innerText()).includes("Frontend Developer Intern"));
    t.check("8 visitors never see the private note", !(await v.page.content()).includes("s4 test invoice"));
    const filtered = await open(null, "/jobs?q=writer");
    t.check("8 no Featured strip on a filtered search", (await filtered.page.locator("section[aria-label='Featured listings']").count()) === 0);
    await q("set session_replication_role = replica"); // fixture only: a listing whose deadline already passed
    await q("insert into jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status,published_at,application_deadline) values ($1,$2,'s4-Expired role','A real beginner friendly role with clear duties.','internship','remote','full_time','internship','Remote',false,'published', now() - interval '20 days', now() - interval '1 day')", [co, empId]);
    await q("set session_replication_role = origin");
    const admin = await open(ADMIN, "/admin");
    await admin.page.getByRole("button", { name: "Run now" }).click();
    await admin.page.getByText(/Done: \d+ listings closed/).waitFor({ timeout: 15000 }).catch(() => {});
    t.check("8 'Run now' closes listings past their deadline", (await one("select status from jobs where title='s4-Expired role'")).status === "closed");
    t.check("8 the owner is told", !!(await one("select 1 ok from notifications where user_id=$1 and type='job_closed' and body like 's4-Expired role%'", [empId])));
    t.check("8 no console errors", errors.length === 0, errors.join(" | "));
  }

  // 9. College dashboards
  {
    const { page, errors } = await open(ADMIN, "/admin/colleges");
    await page.fill("input[name=name]", "s4-RV College of Engineering");
    await Promise.all([page.waitForURL(/msg=added/), page.getByRole("button", { name: "Add", exact: true }).first().click()]);
    await page.getByLabel("Add an officer to s4-RV College of Engineering").fill(OFFICER);
    await Promise.all([page.waitForURL(/msg=staffAdded/), page.locator("form", { has: page.getByLabel("Add an officer to s4-RV College of Engineering") }).getByRole("button", { name: "Add" }).click()]);
    t.check("9 the admin adds a college and an officer", (await page.getByText("Placement officer added.").count()) === 1);
    await axe("/admin/colleges", page);
    const st = await open(STUDENT, "/student/settings");
    await st.page.locator("select[name=collegeId]").selectOption({ label: "s4-RV College of Engineering, Bengaluru" });
    await st.page.getByLabel(/Also show my name/).check();
    await Promise.all([st.page.waitForURL(/college=shared/), st.page.getByRole("button", { name: "Start sharing" }).click()]);
    t.check("9 the student chooses to share, with their name", /placement office now sees/.test(await st.page.locator("#college").innerText()));
    const off = await open(OFFICER, "/college");
    await off.page.waitForFunction(() => /Students sharing\s*1/.test(document.querySelector("main").innerText), null, { timeout: 15000 }).catch(() => {}); // the number counts up from 0
    t.check("9 the officer sees 1 student sharing", /Students sharing\s*1/.test(await off.page.locator("main").innerText()));
    const offMain = await off.page.locator("main").innerText();
    t.check("9 the officer sees the student's name and numbers only", (await off.page.locator("table").innerText().catch(() => "")).includes(studentName) && !offMain.includes("Frontend Developer Intern"), offMain.slice(0, 300).replace(/\s+/g, " "));
    await axe("/college", off.page);
    const notStaff = await open(STUDENT2, "/college");
    t.check("9 a student who is not an officer sees nothing", (await notStaff.page.getByText("You are not a placement officer here").count()) === 1);
    const anon = await open(null, "/college");
    t.check("9 a visitor is sent to log in", anon.page.url().includes("/login"));
    t.check("9 no console errors", errors.length === 0 && st.errors.length === 0 && off.errors.length === 0, [...errors, ...st.errors, ...off.errors].join(" | "));
  }

  // 10. Public API, applicants CSV, calendar file
  {
    const r = await fetch(BASE + "/api/v1/jobs?limit=2&type=internship");
    const body = await r.json();
    t.check("10 the public API answers with listings and CORS", r.status === 200 && body.version === 1 && body.jobs.length === 2 && r.headers.get("access-control-allow-origin") === "*");
    t.check("10 the API shows public fields only", body.jobs.every((j) => !("moderation_note" in j) && j.url.startsWith("http")));
    const e = await context(browser, EMP);
    const csv = await e.request.get(BASE + "/api/employer/applicants-csv");
    const text = await csv.text();
    t.check("10 the employer downloads applicants as CSV", csv.status() === 200 && /text\/csv/.test(csv.headers()["content-type"]) && text.startsWith("﻿Applied on (India),Role,Candidate") && text.includes(studentName), `${csv.status()} ${text.slice(0, 200)}`);
    const s = await context(browser, STUDENT);
    const ics = await s.request.get(BASE + `/api/interviews/${interviewId}/ics`);
    t.check("10 the student downloads the interview for their calendar", ics.status() === 200 && (await ics.text()).includes("BEGIN:VEVENT"));
    const s2 = await context(browser, STUDENT2);
    t.check("10 another student cannot download it", (await s2.request.get(BASE + `/api/interviews/${interviewId}/ics`)).status() === 404);
    const visitorCsv = await fetch(BASE + "/api/employer/applicants-csv");
    t.check("10 a visitor cannot download the CSV", visitorCsv.status === 401);
  }

  // 11. AI match explanations (only when the app runs against the local fake Claude: no real account, no cost)
  const FAKE = process.env.FAKE_CLAUDE_URL ?? "http://127.0.0.1:54340";
  const fakeUp = await fetch(`${FAKE}/__last`).then((r) => r.ok, () => false);
  if (fakeUp) {
    await q("delete from ai_consents where student_id=$1", [sid]);
    const { page, errors } = await open(STUDENT, "/student");
    await page.locator("details summary", { hasText: "Why this match?" }).first().click();
    const box = page.locator("details").first(); // the first match card, which we just opened
    t.check("11 AI is off until the student agrees (consent text explains what is sent)", /Never your name, contact details or résumé/.test(await box.innerText()) && (await box.getByRole("button", { name: "Explain with AI" }).count()) === 0);
    await box.getByLabel("I agree to use AI explanations").check();
    await box.getByRole("button", { name: "Turn on AI explanations" }).click();
    await box.getByRole("button", { name: "Explain with AI" }).waitFor({ timeout: 10000 });
    t.check("11 consent is stored", !!(await one("select 1 ok from ai_consents where student_id=$1", [sid])));
    await box.getByRole("button", { name: "Explain with AI" }).click();
    await box.getByText("Written by AI (Claude)").waitFor({ timeout: 20000 }).catch(() => {});
    const shown = await box.innerText();
    t.check("11 the AI answer is shown as plain text with the 'Written by AI' label", /Good fit\. Your React and Git skills/.test(shown) && !shown.includes("**") && /Written by AI \(Claude\)\. It can be wrong\. You decide/.test(shown), shown.slice(0, 200));
    const sent = (await fetch(`${FAKE}/__last`).then((r) => r.json())).last;
    const body = JSON.stringify(sent?.body ?? {});
    t.check("11 the request used Claude Opus 5.5, low effort and the safety fallback", sent?.body?.model === "claude-opus-5-5" && sent?.body?.fallbacks === "default" && sent?.body?.output_config?.effort === "low" && /server-side-fallback-2026-07-01/.test(sent?.headers?.beta ?? "") && sent?.headers?.hasKey === true);
    t.check("11 nothing personal was sent (no name, e-mail, college or ids)", !body.includes(studentName) && !body.includes("student@test.local") && !body.includes("RV College") && !body.includes(sid));
    const logged = await one("select input, output, outcome from private.ai_logs where student_id=$1 order by id desc limit 1", [sid]);
    const sentInput = JSON.parse(sent.body.messages[0].content.slice(sent.body.messages[0].content.indexOf("{")));
    t.check("11 the use is logged with what the AI saw and said", logged?.outcome === "ok" && /Good fit/.test(logged.output) && logged.input.job.title === sentInput.job.title && JSON.stringify(logged.input.student.skills) === JSON.stringify(sentInput.student.skills));
    await axe("/student with the AI explanation open", page);
    const page2 = (await open(STUDENT, "/student")).page;
    await page2.locator("details summary", { hasText: "Why this match?" }).first().click();
    await page2.locator("details[open]").first().getByRole("button", { name: "Turn AI off" }).click();
    await page2.locator("details[open]").first().getByLabel("I agree to use AI explanations").waitFor({ timeout: 10000 });
    t.check("11 the student can turn AI off again", !(await one("select 1 ok from ai_consents where student_id=$1", [sid])));
    const offText = await (await open(STUDENT, "/student/applications")).ctx.request.get(BASE + "/api/account/export");
    t.check("11 'Download my data' includes the AI log", offText.status() === 200 && /"ai_uses"/.test(await offText.text()));
    t.check("11 no console errors", errors.length === 0, errors.join(" | "));
  } else {
    console.log("  (skipped 11: the fake Claude server is not running)");
  }
} catch (err) {
  t.check("the journey ran to the end", false, err.stack?.split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await q("delete from interviews where meeting_link='https://meet.example.com/s4'");
  await q("delete from applications where student_id=$1 and job_id=$2", [sid, reactJob.id]);
  await q("delete from notifications where body like 's4-%'");
  await q("delete from college_consents where student_id=$1", [sid]);
  await q("delete from ai_consents where student_id=$1", [sid]);
  await q("delete from private.ai_logs where student_id=$1", [sid]);
  await cleanup();
  await db.end();
}
process.exit(t.done() ? 0 : 1);
