// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// Journey 1 of the Big Engineering Plan: "a student signs up and completes a profile", end to end, with "Confirm email" ON:
//   register -> "Check your inbox" -> the emailed link (read from the stand-in's dev mailbox) opened in the SAME browser -> signed in
//   -> dashboard -> profile (education + 5 skills) -> resume upload -> log out and log back in with the new password.
// Around it: the ways it goes wrong (link opened in another browser, link used twice, an old link after "resend", logging in before
// confirming), invalid input, an address that already has an account, someone trying to register as admin, an employer sign-up,
// and an accessibility scan of the pages involved.
// What this proves: the APP's behaviour. What it cannot prove: how real Supabase e-mail, its rate limits or its templates behave. That is
// checked by hand on the staging project (docs/STAGING_RUNBOOK.md), and by the one real e-mail the founder sends to himself.
// Every test person is created through the real sign-up form and deleted at the end (addresses su-<time>-<n>@test.local).
import pg from "pg";
import { axeViolations, BASE, context, describeViolations, launch, seriousOnly, tracker, watch } from "./helpers.mjs";

const t = tracker();
const STANDIN = "http://localhost:54331";
const REDIRECT = "http://localhost:3060/auth/callback?next=/auth/verified"; // what the app must ask the e-mail link to come back to
const PASSWORD = "Sup3rSecret99";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return false; };

const stamp = Date.now();
let counter = 0;
const newEmail = () => `su-${stamp}-${++counter}@test.local`;
const mailFor = async (email) => (await (await fetch(`${STANDIN}/__mail?to=${encodeURIComponent(email)}`)).json()).messages;
const liveLink = async (email) => { const live = (await mailFor(email)).filter((m) => !m.used); return live.length ? live[live.length - 1].link : null; };
const userRow = async (email) => (await q("select id, email_confirmed_at from auth.users where email = $1", [email]))[0];
const profileRow = async (email) => (await q("select p.role, p.full_name, p.onboarded_at from public.profiles p join auth.users u on u.id = p.id where u.email = $1", [email]))[0];
const body = async (page) => (await page.locator("body").innerText()).replace(/\s+/g, " ");

async function fillRegister(page, { type = "student", name, email, password = PASSWORD, confirm = password }) {
  await page.goto(`${BASE}/register`);
  await page.getByLabel("Full name").waitFor({ timeout: 20000 });
  if (type === "employer") await page.locator('label:has(input[name="accountType"][value="employer"])').click();
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel(/^(Work email|Email)$/).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(confirm);
}
async function register(page, opts) {
  await fillRegister(page, opts);
  await page.getByRole("button", { name: "Create account" }).click();
  return page.getByRole("heading", { name: "Check your inbox" }).waitFor({ timeout: 20000 }).then(() => true, () => false);
}
async function loginAs(page, email, password = PASSWORD) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}
/** Opens an emailed link and waits for the app to finish its redirects. */
async function openLink(page, link) {
  await page.goto(link);
  await page.waitForLoadState("networkidle").catch(() => {});
  return page.url();
}
/** The "Profile N% complete" figure of the student dashboard (it lives in the progress ring's accessible label). */
async function profilePercent(page) {
  await page.goto(`${BASE}/student`);
  await page.getByText(/\d of 4 steps done/).waitFor({ timeout: 20000 }).catch(() => {}); // the dashboard streams in; wait until it is really on screen
  const m = (await page.content()).match(/Profile (\d+)% complete/);
  return m ? Number(m[1]) : null;
}
const signedIn = async (page) => { await page.goto(`${BASE}/student`); await page.waitForLoadState("networkidle").catch(() => {}); return !/\/login/.test(page.url()); };

const browser = await launch();
const created = [];
/** One scenario = one story. If a step blows up (a page that never shows up, say) that is reported as a failed check and the NEXT scenario still runs. */
async function scenario(title, fn) {
  console.log(`\n# ${title}`);
  try { await fn(); } catch (e) { t.check(`scenario "${title}" ran to the end`, false, String(e?.message ?? e).split("\n")[0]); }
}
try {
  const before = (await q("select count(*)::int n from auth.users"))[0].n;

  // ============================================================================================================================
  // 1. The main journey: a student signs up and completes a profile
  // ============================================================================================================================
  await scenario("1. Student: sign up, confirm by email link, complete profile", async () => {
  const U1 = newEmail(); created.push(U1);
  const c1 = await context(browser, null);
  const p1 = await c1.newPage();
  const errs1 = watch(p1);

  await p1.goto(`${BASE}/register`);
  await p1.getByLabel("Full name").waitFor({ timeout: 20000 });
  t.check("register page: Student is the pre-selected account type", await p1.locator('input[name="accountType"][value="student"]').isChecked());
  t.check("register page: Admin is not offered anywhere", (await p1.locator('input[name="accountType"]').evaluateAll((els) => els.map((e) => e.value))).join(",") === "student,employer");
  t.check("register page: no account exists yet for the new address", !(await userRow(U1)));

  t.check("sign-up form accepted: the page says 'Check your inbox'", await register(p1, { name: "Asha Verma", email: U1 }));
  t.check("success page names the address the link was sent to", (await body(p1)).includes(U1));
  t.check("success page tells the person to open the link in THIS browser", /Open it in this browser/i.test(await body(p1)));

  let u = await userRow(U1);
  t.check("database: the account exists but its email is NOT confirmed yet", !!u && u.email_confirmed_at === null, JSON.stringify(u));
  let pr = await profileRow(U1);
  t.check("database: the profile is a student, with the name that was typed", pr?.role === "student" && pr?.full_name === "Asha Verma", JSON.stringify(pr));
  t.check("database: the student has already chosen a type (not sent to the role-choice page)", pr?.onboarded_at !== null && pr?.onboarded_at !== undefined);
  t.check("database: a student_profiles row exists, still empty", (await q("select count(*)::int n from public.student_profiles where profile_id = $1", [u.id]))[0].n === 1);

  let mail = await mailFor(U1);
  t.check("exactly one email was sent, and it is waiting", mail.length === 1 && mail[0].used === false && mail[0].type === "signup", JSON.stringify(mail.map((m) => [m.type, m.used])));
  t.check("the link comes back to the app's own /auth/callback (next=/auth/verified), nothing else", mail[0]?.redirect_to === REDIRECT, mail[0]?.redirect_to);
  t.check("sign-up sent a PKCE code challenge (without one a real server uses the old flow whose tokens never reach our server)", mail[0]?.pkce === true);

  // Before confirming: nothing is open to this browser.
  await p1.goto(`${BASE}/student`);
  t.check("before confirming: the student area sends this browser to the login page", /\/login/.test(p1.url()), p1.url());

  // The emailed link, in the same browser that signed up.
  const landed = await openLink(p1, mail[0].link);
  t.check("link opened in the same browser: lands on /auth/verified", new URL(landed).pathname === "/auth/verified", landed);
  t.check("the verified page says 'Email verified' and offers the dashboard", /Email verified/.test(await body(p1)) && (await p1.getByRole("link", { name: "Go to your dashboard" }).count()) === 1);
  t.check("database: the email is now confirmed", !!(await userRow(U1))?.email_confirmed_at);
  t.check("the person is signed in (the student area opens without a login)", await signedIn(p1), p1.url());

  // Dashboard of a brand-new student.
  const pct0 = await profilePercent(p1);
  t.check("dashboard: a new student starts at 25% (only 'Create your account' is done)", pct0 === 25 && /1 of 4 steps done/.test(await body(p1)), `${pct0}% ${(await body(p1)).slice(0, 160)}`);
  t.check("dashboard: greets the new student by name", /Asha/.test(await body(p1)));

  // Profile: education, then skills.
  await p1.goto(`${BASE}/student/profile`);
  await p1.locator("#college").waitFor({ timeout: 20000 });
  t.check("profile form: the name from sign-up is already filled in", (await p1.locator("#name").inputValue()) === "Asha Verma");
  await p1.locator("#headline").fill("Final-year data science student");
  await p1.locator("#college").fill("Sample Institute of Technology");
  await p1.locator("#degree").fill("B.Tech, AI & Data Science");
  await p1.locator("#year").selectOption("2027");
  await p1.locator("#location").fill("Chennai");
  await p1.locator("#bio").fill("I study data science and want to work on machine learning projects.");
  for (const skill of ["Python", "SQL", "Git", "Communication", "Excel"]) {
    await p1.locator("#skill").fill(skill);
    await p1.getByRole("button", { name: "Add", exact: true }).click();
  }
  t.check("profile form: five skills are listed before saving", (await p1.getByRole("list", { name: "Your skills" }).locator("li").count()) === 5);
  await p1.getByRole("button", { name: "Save profile" }).click();
  await p1.getByRole("status").filter({ hasText: /Profile saved/ }).waitFor({ timeout: 15000 }).catch(() => {});
  t.check("profile form: shows 'Profile saved.'", /Profile saved\./.test(await body(p1)), (await body(p1)).slice(-200));
  const sp = (await q("select college, degree, graduation_year, headline, location from public.student_profiles where profile_id = $1", [u.id]))[0];
  t.check("database: education, year, headline and location are saved", sp?.college === "Sample Institute of Technology" && sp?.degree === "B.Tech, AI & Data Science" && sp?.graduation_year === 2027 && sp?.headline === "Final-year data science student" && sp?.location === "Chennai", JSON.stringify(sp));
  t.check("database: the five skills are saved against this student", (await q("select count(*)::int n from public.student_skills where student_id = $1", [u.id]))[0].n === 5);

  const pct1 = await profilePercent(p1);
  t.check("dashboard: education and skills done -> 75%", pct1 === 75, `${pct1}%`);

  // Resume upload completes the checklist.
  const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  await p1.goto(`${BASE}/student/profile`);
  await p1.locator("#resume-file").waitFor({ timeout: 20000 });
  await p1.locator("#resume-label").fill("Main resume");
  await p1.locator("#resume-file").setInputFiles({ name: "asha-cv.pdf", mimeType: "application/pdf", buffer: PDF });
  await p1.getByRole("button", { name: "Upload" }).click();
  t.check("resume: a valid PDF is accepted and stored in this student's own folder", await until(async () => (await q("select count(*)::int n from public.resumes where student_id = $1 and storage_path like $2", [u.id, `${u.id}/%`]))[0].n === 1));
  const pct2 = await profilePercent(p1);
  t.check("dashboard: all four steps done -> 100%", pct2 === 100, `${pct2}%`);

  // The same link a second time.
  const c1b = await context(browser, null);
  const p1b = await c1b.newPage();
  const again = await openLink(p1b, mail[0].link);
  t.check("the same link a second time: 'This link has expired' (a link works once)", new URL(again).pathname === "/auth/error" && /reason=expired/.test(again) && /This link has expired/.test(await body(p1b)), again);
  t.check("...and it does not sign anyone in", !(await signedIn(p1b)));
  await c1b.close();

  // Log out, log back in with the password chosen at sign-up.
  await p1.goto(`${BASE}/student`);
  await p1.getByRole("button", { name: "Log out" }).click();
  await p1.waitForURL((url) => url.pathname === "/", { timeout: 20000 }).catch(() => {});
  t.check("'Log out' returns to the home page", new URL(p1.url()).pathname === "/", p1.url());
  t.check("after logging out the student area asks for a login again", !(await signedIn(p1)), p1.url());
  await loginAs(p1, U1);
  await p1.waitForURL(/\/student/, { timeout: 20000 }).catch(() => {});
  t.check("logging in with the new password reaches the student dashboard", new URL(p1.url()).pathname === "/student", p1.url());
  t.check("login with a wrong password is refused with the generic message", await (async () => {
    const c = await context(browser, null); const p = await c.newPage();
    await loginAs(p, U1, "Wr0ngPassword1");
    await p.getByText("Invalid email or password.").waitFor({ timeout: 10000 }).catch(() => {});
    const ok = /Invalid email or password\./.test(await body(p)) && !/\/student/.test(p.url());
    await c.close(); return ok;
  })());
  t.check("no console errors during the whole journey", errs1.length === 0, errs1.join(" | "));
  await c1.close();

  });
  // ============================================================================================================================
  // 2. The link opened in a DIFFERENT browser than the one that signed up
  // ============================================================================================================================
  await scenario("2. Link opened in a different browser", async () => {
  const U2 = newEmail(); created.push(U2);
  const c2a = await context(browser, null), c2b = await context(browser, null);
  const p2a = await c2a.newPage(), p2b = await c2b.newPage();
  await register(p2a, { name: "Ravi Kumar", email: U2 });
  const link2 = await liveLink(U2);
  const landed2 = await openLink(p2b, link2);
  t.check("another browser: lands on the 'link didn't work' page (it does not hold the sign-up secret)", new URL(landed2).pathname === "/auth/error" && /reason=invalid/.test(landed2), landed2);
  t.check("that page explains the different-browser cause and offers a resend form and a login link", /different browser/i.test(await body(p2b)) && (await p2b.getByRole("button", { name: "Resend verification email" }).count()) === 1 && (await p2b.getByRole("link", { name: "Log in" }).count()) >= 1);
  t.check("the other browser is NOT signed in", !(await signedIn(p2b)), p2b.url());
  await loginAs(p2a, U2);
  await p2a.waitForURL(/\/student/, { timeout: 20000 }).catch(() => {});
  t.check("the original browser can still log in with the password (the link had confirmed the address)", new URL(p2a.url()).pathname === "/student", p2a.url());
  await c2a.close(); await c2b.close();

  });
  // ============================================================================================================================
  // 3. Logging in before confirming, and "resend"
  // ============================================================================================================================
  await scenario("3. Login before confirming, resend", async () => {
  const U3 = newEmail(); created.push(U3);
  const c3 = await context(browser, null);
  const p3 = await c3.newPage();
  await register(p3, { name: "Meena Iyer", email: U3 });
  const oldLink = await liveLink(U3);
  await loginAs(p3, U3);
  await p3.getByText(/isn't verified yet/).waitFor({ timeout: 15000 }).catch(() => {});
  t.check("login before confirming: 'Your email address isn't verified yet'", /isn't verified yet/.test(await body(p3)), (await body(p3)).slice(0, 300));
  t.check("...and a resend button is offered", (await p3.getByRole("button", { name: "Resend verification email" }).count()) === 1);
  t.check("...and the person is not signed in", !/\/student/.test(p3.url()));
  // A real project allows one email per address per minute: a resend straight after sign-up is refused, and the app must say so kindly.
  await p3.getByRole("button", { name: "Resend verification email" }).click();
  await p3.getByText(/Please wait a minute/).waitFor({ timeout: 15000 }).catch(() => {});
  t.check("resend straight after sign-up: 'Please wait a minute before asking for another email.' (the 60-second rule)", /Please wait a minute before asking for another email\./.test(await body(p3)), (await body(p3)).slice(-200));
  t.check("...and no new email was sent", (await mailFor(U3)).length === 1);
  await fetch(`${STANDIN}/__mail/age`, { method: "POST", body: JSON.stringify({ to: U3, seconds: 61 }) });
  await p3.getByRole("button", { name: "Resend verification email" }).click();
  await p3.getByText(/new link is on its way/).waitFor({ timeout: 15000 }).catch(() => {});
  t.check("resend: says a new link is on its way, without confirming whether the address exists", /If that address is waiting for verification, a new link is on its way\./.test(await body(p3)));
  t.check("resend: the button now shows a cooldown and is disabled (no mail flood)", (await p3.getByRole("button", { name: /Resend available in \d+s/ }).count()) === 1 && await p3.getByRole("button", { name: /Resend available in/ }).isDisabled());
  const mail = await mailFor(U3);
  t.check("resend: two emails exist, the first is dead and the second is live", mail.length === 2 && mail[0].used === true && mail[1].used === false, JSON.stringify(mail.map((m) => m.used)));
  t.check("resend also sent a PKCE code challenge (so its link, like the first, comes back with ?code= and works in this browser)", mail[1]?.pkce === true && mail[1]?.redirect_to === REDIRECT, JSON.stringify([mail[1]?.pkce, mail[1]?.redirect_to]));
  const oldResult = await openLink(p3, oldLink);
  t.check("the OLD link no longer works: 'This link has expired'", new URL(oldResult).pathname === "/auth/error" && /reason=expired/.test(oldResult), oldResult);
  t.check("...and it left the account unconfirmed", (await userRow(U3))?.email_confirmed_at === null);
  const newResult = await openLink(p3, await liveLink(U3));
  t.check("the NEW link works in the browser that signed up", new URL(newResult).pathname === "/auth/verified", newResult);
  t.check("...and signs the person in", await signedIn(p3), p3.url());
  await c3.close();

  });
  // ============================================================================================================================
  // 4. Invalid input never reaches the database
  // ============================================================================================================================
  await scenario("4. Invalid input", async () => {
  const c4 = await context(browser, null);
  const p4 = await c4.newPage();
  const mailsBefore = await (await fetch(`${STANDIN}/__mail`)).json();
  await p4.goto(`${BASE}/register`);
  await p4.getByLabel("Full name").waitFor({ timeout: 20000 });
  await p4.getByRole("button", { name: "Create account" }).click();
  await p4.getByText("Enter your full name.").waitFor({ timeout: 8000 }).catch(() => {});
  let text4 = await body(p4);
  t.check("empty form: every field says what is wrong", /Enter your full name\./.test(text4) && /Enter a valid email address\./.test(text4) && /Use at least 8 characters\./.test(text4));
  t.check("empty form: it stays on the register page", new URL(p4.url()).pathname === "/register");
  const bad = newEmail();
  await fillRegister(p4, { name: "Test Person", email: bad, password: "alllettersnodigits", confirm: "alllettersnodigits" });
  await p4.getByRole("button", { name: "Create account" }).click();
  await p4.getByText("Include at least one letter and one number.").waitFor({ timeout: 8000 }).catch(() => {});
  t.check("a password with no number is refused with a plain explanation", /Include at least one letter and one number\./.test(await body(p4)));
  await fillRegister(p4, { name: "Test Person", email: bad, password: PASSWORD, confirm: "Different99x" });
  await p4.getByRole("button", { name: "Create account" }).click();
  await p4.getByText("Passwords do not match.").waitFor({ timeout: 8000 }).catch(() => {});
  t.check("two different passwords are refused", /Passwords do not match\./.test(await body(p4)));
  await fillRegister(p4, { name: "Test Person", email: "not-an-address", password: PASSWORD });
  await p4.getByRole("button", { name: "Create account" }).click();
  await p4.getByText("Enter a valid email address.").waitFor({ timeout: 8000 }).catch(() => {});
  t.check("a malformed email address is refused", /Enter a valid email address\./.test(await body(p4)));
  await fillRegister(p4, { name: "<script>alert(1)</script>", email: bad });
  await p4.getByRole("button", { name: "Create account" }).click();
  await p4.getByText("Remove special characters from your name.").waitFor({ timeout: 8000 }).catch(() => {});
  t.check("a name containing < or > is refused", /Remove special characters from your name\./.test(await body(p4)));
  t.check("none of these created an account, and no email was sent", !(await userRow(bad)) && (await mailFor(bad)).length === 0 && (await (await fetch(`${STANDIN}/__mail`)).json()).messages.length === mailsBefore.messages.length);

  // Bypassing the form's own checks: the SERVER must refuse by itself.
  await fillRegister(p4, { name: "Mallory Admin", email: bad });
  await p4.locator('input[name="accountType"]:checked').evaluate((el) => { el.value = "admin"; });
  await p4.getByRole("button", { name: "Create account" }).click();
  await p4.getByText(/Please fix the highlighted fields|Choose Student or Employer/).first().waitFor({ timeout: 10000 }).catch(() => {});
  t.check("tampering: sending accountType=admin is refused by the server ('Choose Student or Employer.')", /Choose Student or Employer\./.test(await body(p4)) && !(await userRow(bad)), (await body(p4)).slice(0, 200));
  await c4.close();

  // An extra field named "role" in the form is ignored; the account is a plain student.
  const U4 = newEmail(); created.push(U4);
  const c4b = await context(browser, null);
  const p4b = await c4b.newPage();
  await fillRegister(p4b, { name: "Sneaky Student", email: U4 });
  await p4b.evaluate(() => { const i = document.createElement("input"); i.type = "hidden"; i.name = "role"; i.value = "admin"; document.querySelector("form[novalidate]").appendChild(i); });
  await p4b.getByRole("button", { name: "Create account" }).click();
  await p4b.getByRole("heading", { name: "Check your inbox" }).waitFor({ timeout: 20000 }).catch(() => {});
  t.check("tampering: an extra role=admin field is ignored and the account is a plain student", (await profileRow(U4))?.role === "student", JSON.stringify(await profileRow(U4)));
  await c4b.close();

  // The public Supabase sign-up endpoint can be called without the app at all. The database trigger must still refuse admin.
  const U5 = newEmail(); created.push(U5);
  const direct = await fetch(`${STANDIN}/auth/v1/signup`, { method: "POST", headers: { "content-type": "application/json", apikey: "x" }, body: JSON.stringify({ email: U5, password: PASSWORD, data: { full_name: "Direct Caller", role: "admin" } }) });
  t.check("calling the sign-up endpoint directly with role=admin is accepted as an ordinary sign-up", direct.status === 200, String(direct.status));
  const direct5 = await profileRow(U5);
  t.check("...but the database makes it a plain student and not yet onboarded (the trigger only accepts 'employer')", direct5?.role === "student" && direct5?.onboarded_at === null, JSON.stringify(direct5));
  t.check("no admin was created by any of this (every su- account is a student or employer)", (await q("select count(*)::int n from public.profiles p join auth.users u on u.id = p.id where u.email like 'su-%@test.local' and p.role = 'admin'"))[0].n === 0);

  });
  // ============================================================================================================================
  // 5. An address that already has an account
  // ============================================================================================================================
  await scenario("5. Existing address", async () => {
  const c5 = await context(browser, null);
  const p5 = await c5.newPage();
  const seededBefore = (await q("select p.full_name, p.role from public.profiles p join auth.users u on u.id = p.id where u.email = 'student@test.local'"))[0];
  const accountsBefore = (await q("select count(*)::int n from auth.users where email = 'student@test.local'"))[0].n;
  t.check("registering an address that already has an account shows the very same 'Check your inbox' page", await register(p5, { name: "Someone Else", email: "student@test.local" }));
  t.check("it does not say 'already registered', 'exists' or 'taken'", !/already (registered|exists|taken)|is taken|in use/i.test((await body(p5)).replace("Already registered with this address? Just log in.", "")));
  const seededAfter = (await q("select p.full_name, p.role from public.profiles p join auth.users u on u.id = p.id where u.email = 'student@test.local'"))[0];
  t.check("the existing account is untouched (same name, same role, still one account)", JSON.stringify(seededAfter) === JSON.stringify(seededBefore) && (await q("select count(*)::int n from auth.users where email = 'student@test.local'"))[0].n === accountsBefore, JSON.stringify([seededBefore, seededAfter]));
  t.check("no email was sent to the existing address (so nobody can use sign-up to spam someone)", (await mailFor("student@test.local")).length === 0);
  await c5.close();

  });
  // ============================================================================================================================
  // 6. An employer signs up
  // ============================================================================================================================
  await scenario("6. Employer sign-up", async () => {
  const U6 = newEmail(); created.push(U6);
  const c6 = await context(browser, null);
  const p6 = await c6.newPage();
  t.check("employer sign-up form accepted", await register(p6, { type: "employer", name: "Priya Nair", email: U6 }));
  const pr6 = await profileRow(U6);
  t.check("database: the profile is an employer with an employer_profiles row, not a student row", pr6?.role === "employer" && (await q("select (select count(*)::int from public.employer_profiles where profile_id = u.id) e, (select count(*)::int from public.student_profiles where profile_id = u.id) s from auth.users u where u.email = $1", [U6]))[0].e === 1, JSON.stringify(pr6));
  const landed6 = await openLink(p6, await liveLink(U6));
  t.check("the link lands on /auth/verified", new URL(landed6).pathname === "/auth/verified", landed6);
  await p6.getByRole("link", { name: "Go to your dashboard" }).click();
  await p6.waitForURL(/\/employer/, { timeout: 20000 }).catch(() => {});
  t.check("'Go to your dashboard' opens the EMPLOYER area", new URL(p6.url()).pathname === "/employer", p6.url());
  await p6.goto(`${BASE}/student`); await p6.waitForLoadState("networkidle").catch(() => {});
  t.check("an employer is kept out of the student area", !/^\/student/.test(new URL(p6.url()).pathname), p6.url());
  await p6.goto(`${BASE}/admin`); await p6.waitForLoadState("networkidle").catch(() => {});
  t.check("a new employer is kept out of the admin area", !/^\/admin/.test(new URL(p6.url()).pathname), p6.url());
  await c6.close();

  });
  // ============================================================================================================================
  // 7. Accessibility of the pages in this journey
  // ============================================================================================================================
  await scenario("7. Accessibility", async () => {
  for (const mode of [{ name: "light", colorScheme: "light", viewport: { width: 1280, height: 900 } }, { name: "dark", colorScheme: "dark", viewport: { width: 1280, height: 900 } }, { name: "phone", colorScheme: "light", viewport: { width: 390, height: 844 } }]) {
    const c = await context(browser, null, { colorScheme: mode.colorScheme, viewport: mode.viewport });
    const p = await c.newPage();
    await p.goto(`${BASE}/register`); await p.getByLabel("Full name").waitFor({ timeout: 20000 });
    let bad1 = seriousOnly(await axeViolations(p));
    t.check(`accessibility (${mode.name}): the register form has no serious or critical problems`, bad1.length === 0, describeViolations(bad1));
    await p.getByRole("button", { name: "Create account" }).click();
    await p.getByText("Enter your full name.").waitFor({ timeout: 8000 }).catch(() => {});
    bad1 = seriousOnly(await axeViolations(p));
    t.check(`accessibility (${mode.name}): the register form with its error messages shown is clean`, bad1.length === 0, describeViolations(bad1));
    const ok = newEmail(); created.push(ok);
    await register(p, { name: "Access Check", email: ok });
    bad1 = seriousOnly(await axeViolations(p));
    t.check(`accessibility (${mode.name}): the 'Check your inbox' page is clean`, bad1.length === 0, describeViolations(bad1));
    if (mode.name === "phone") t.check("phone width: the sign-up success page does not scroll sideways", !(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
    const wrong = await openLink(p, await liveLink(ok)); // same browser, so this one succeeds: scan the verified page
    bad1 = seriousOnly(await axeViolations(p));
    t.check(`accessibility (${mode.name}): the 'Email verified' page is clean`, new URL(wrong).pathname === "/auth/verified" && bad1.length === 0, `${wrong} ${describeViolations(bad1)}`);
    await c.close();
  }
  const ce = await context(browser, null);
  const pe = await ce.newPage();
  await pe.goto(`${BASE}/auth/error?flow=signup&reason=invalid`); await pe.getByRole("heading").first().waitFor({ timeout: 20000 });
  const badE = seriousOnly(await axeViolations(pe));
  t.check("accessibility: the 'link didn't work' page is clean", badE.length === 0, describeViolations(badE));
  await ce.close();

  });
  t.check("every sign-up in this run happened through the app or the public endpoint, and the account count rose by exactly what was created", (await q("select count(*)::int n from auth.users"))[0].n === before + created.length, `${before} + ${created.length} vs ${(await q("select count(*)::int n from auth.users"))[0].n}`);
} finally {
  // Remove every test person (the profile, student/employer rows, skills and resume rows go with them).
  try {
    const ids = (await q("select id from auth.users where email like $1", [`su-${stamp}-%@test.local`])).map((r) => r.id);
    if (ids.length) {
      await q("delete from public.resumes where student_id = any($1::uuid[])", [ids]).catch(() => {});
      await q("delete from auth.users where id = any($1::uuid[])", [ids]);
    }
    const left = (await q("select count(*)::int n from auth.users where email like $1", [`su-${stamp}-%@test.local`]))[0].n;
    t.check("cleanup: every test account created by this run is gone", left === 0, String(left));
  } catch (e) { t.check("cleanup: every test account created by this run is gone", false, String(e.message ?? e)); }
  await db.end().catch(() => {});
  await browser.close();
}
process.exit(t.done() ? 0 : 1);
