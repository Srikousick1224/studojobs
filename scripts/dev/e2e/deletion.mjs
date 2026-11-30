// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// A student deletes their own account from Settings > Security (needs migration 015). The journey checks, in a real browser:
//   - every refusal leaves everything in place (wrong phrase, missing or wrong password, employer, anonymous),
//   - the password is checked BEFORE any file is touched,
//   - a successful deletion removes the account, its data AND the file bytes (a link made before the deletion stops working),
//     and nobody else's data, files, listings or company,
//   - the cookies are cleared, the old session and the old password no longer work, the Back button shows no old pages,
//   - the safety net: a file the app cannot see (in a sub-folder) stops the deletion with a clear message, and a retry works,
//   - Google-only accounts are asked for the phrase only, the sixth wrong-password try is blocked, the open form passes axe.
// Creates its own fixtures (e-mail addresses start with "dl-") and removes them at the end.
import fs from "node:fs";
import pg from "pg";
import { axeViolations, BASE, COOKIE_NAME, context, describeViolations, launch, seriousOnly, tracker, watch } from "./helpers.mjs";
import { cookieValue, mint } from "../mint-session.mjs";

const t = tracker();
const SUPA = process.env.STANDIN_URL ?? "http://localhost:54331";
const SHOTS = process.env.SHOTS ?? "/tmp/claude-0/shots";
fs.mkdirSync(SHOTS, { recursive: true });
const PASSWORD = process.env.LOCAL_TEST_PASSWORD ?? "Password123!";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const n = async (sql, p = []) => (await q(sql, p))[0].n;

if (!(await q("select to_regprocedure('public.delete_my_account()') is not null as ok"))[0].ok) { console.log("Migration 015 is not applied to this database: apply it first (bash scripts/dev/up.sh does)."); process.exit(1); }
const hasCommunity = (await q("select to_regclass('public.community_posts') is not null as ok"))[0].ok;
const counterBefore = await n("select coalesce(max(id), 0)::int as n from private.account_deletions");
const made = []; // every user id this journey creates, so cleanup also finds storage rows of people who were deleted

async function cleanup() {
  await q("delete from storage.objects where bucket_id = 'resumes' and (storage.foldername(name))[1] = any($1::text[])", [made]);
  await q("delete from companies where slug like 'dl-%'"); // cascades the listing and the applications to it
  await q("delete from auth.users where email like 'dl-%@test.local'");
  await q("delete from private.account_deletions where id > $1", [counterBefore]);
}
await cleanup();

// ---- helpers for fixtures ------------------------------------------------------------------------------------------------------
async function makeUser(tag, { role = "student", google = false } = {}) {
  const email = `dl-${tag}@test.local`;
  const meta = JSON.stringify({ role, full_name: `DL ${tag}` });
  const id = google
    ? (await q("insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3) returning id", [email, meta, JSON.stringify({ provider: "google", providers: ["google"] })]))[0].id
    : (await q("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, meta]))[0].id;
  made.push(id);
  if (google) { // a social sign-up still has to pick a type; this person already did
    await q("update profiles set onboarded_at = now() where id = $1", [id]);
    await q("insert into student_profiles (profile_id) values ($1) on conflict do nothing", [id]);
  }
  return { id, email };
}
const authHeader = async (email) => ({ Authorization: `Bearer ${(await mint(email)).access_token}` });
async function upload(user, name) {
  const r = await fetch(`${SUPA}/storage/v1/object/resumes/${user.id}/${name}`, { method: "POST", headers: { ...(await authHeader(user.email)), "Content-Type": "application/pdf" }, body: Buffer.from("%PDF-1.4\n% e2e\n") });
  if (!r.ok) throw new Error(`upload ${name}: ${r.status} ${await r.text()}`);
}
async function signedUrl(user, name) {
  const r = await fetch(`${SUPA}/storage/v1/object/sign/resumes/${user.id}/${name}`, { method: "POST", headers: { ...(await authHeader(user.email)), "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 300 }) });
  return `${SUPA}/storage/v1${(await r.json()).signedURL}`;
}
const status = async (url) => (await fetch(url)).status;
async function addResume(user, name, { row = true } = {}) {
  await upload(user, name);
  if (row) await q("insert into resumes (student_id, label, storage_path, file_name, mime_type, size_bytes) values ($1, 'CV', $2, $3, 'application/pdf', 1000)", [user.id, `${user.id}/${name}`, name]);
}
const rpcDelete = async (token) => {
  const r = await fetch(`${SUPA}/rest/v1/rpc/delete_my_account`, { method: "POST", headers: { Authorization: `Bearer ${token}`, apikey: "local", "Content-Type": "application/json" }, body: "{}" });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const exists = async (id) => (await n("select count(*)::int as n from auth.users where id = $1", [id])) === 1;
const files = async (user) => n("select count(*)::int as n from storage.objects where bucket_id = 'resumes' and (storage.foldername(name))[1] = $1", [user.id]);
const counter = async () => (await q("select role from private.account_deletions where id > $1 order by id", [counterBefore])).map((r) => r.role);

// ---- fixtures ------------------------------------------------------------------------------------------------------------------------------
const emp = await makeUser("employer", { role: "employer" });
const co = (await q("insert into companies (owner_id, name, slug, website, about, verification_status, location) values ($1, 'DL Co', 'dl-co', 'https://dl.example', 'We hire beginners.', 'approved', 'Chennai') returning id", [emp.id]))[0].id;
await db.query("begin"); await db.query("set local session_replication_role = replica"); // an operator-made listing, whatever the moderation rules are
const job = (await db.query(`insert into jobs (company_id, created_by, title, summary, type, work_mode, employment, level, location, is_paid, status, published_at)
  values ($1, $2, 'DL Listing', 'A real beginner friendly role with clear duties.', 'internship', 'remote', 'full_time', 'internship', 'Chennai', false, 'published', now()) returning id`, [co, emp.id])).rows[0].id;
await db.query("commit");

const asha = await makeUser("asha"), by = await makeUser("bystander"), nested = await makeUser("nested"), gg = await makeUser("google", { google: true }), rl = await makeUser("rate");
for (const s of [asha, by, nested, gg, rl]) await q("insert into applications (job_id, student_id) values ($1, $2)", [job, s.id]);
await q("insert into saved_jobs (student_id, job_id) values ($1, $2)", [asha.id, job]);
await addResume(asha, "cv-main.pdf");
await addResume(asha, "old-orphan.pdf", { row: false }); // a file with no row: only the folder listing can find it
await addResume(by, "keep.pdf");
await addResume(nested, "a.pdf");
await q("insert into storage.objects (bucket_id, name) values ('resumes', $1)", [`${nested.id}/sub/deep.pdf`]); // two levels deep: the app's folder listing does not show it
let postBy = null;
if (hasCommunity) {
  await q("insert into community_posts (author_id, title, body) values ($1, 'Asha asks', 'Body text of the question from Asha')", [asha.id]);
  postBy = (await q("insert into community_posts (author_id, title, body) values ($1, 'Bystander shares', 'Body text of tips from the bystander') returning id", [by.id]))[0].id;
  await q("insert into community_comments (post_id, author_id, body) values ($1, $2, 'Asha comments under the bystander post')", [postBy, asha.id]);
}
const oldAshaCookie = cookieValue(await mint(asha.email));
const oldAshaToken = (await mint(asha.email)).access_token;
const urlMain = await signedUrl(asha, "cv-main.pdf"), urlOrphan = await signedUrl(asha, "old-orphan.pdf"), urlBy = await signedUrl(by, "keep.pdf");

const browser = await launch();
const settle = (page) => page.waitForLoadState("networkidle").catch(() => {});
async function openSecurity(page, area = "student") {
  await page.goto(`${BASE}/${area}/settings`);
  await page.getByRole("tab", { name: "Security" }).waitFor({ timeout: 20000 });
  await settle(page);
  await page.getByRole("tab", { name: "Security" }).click();
  await page.getByRole("heading", { name: /^(Delete account)$/ }).waitFor({ timeout: 10000 });
}
/** Presses "Delete my account…" until the form is there (a click that lands before the page is ready is simply lost). */
async function openForm(page) {
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: /Delete my account…/ }).click();
    if (await page.locator("#del-phrase").waitFor({ timeout: 2500 }).then(() => true, () => false)) return true;
  }
  return false;
}
const submit = (page) => page.getByRole("button", { name: "Delete my account for good" }).click();
const fillPhrase = (page, v) => page.locator("#del-phrase").fill(v);
const fillPassword = (page, v) => page.locator("#del-password").fill(v);

try {
  // ============================== the data export includes community data (it is what deletion removes) ==============================
  let ctx = await context(browser, asha.email); let page = await ctx.newPage(); let errs = watch(page);
  await openSecurity(page);
  t.check("student: the card names what is removed", (await page.locator("section", { has: page.getByRole("heading", { name: "Delete account" }) }).locator("li").count()) === 5);
  t.check("student: 'Delete my account…' starts closed", (await page.locator("#del-phrase").count()) === 0 && (await page.getByRole("button", { name: /Delete my account…/ }).count()) === 1);
  const exp = await page.request.get(`${BASE}/api/account/export`);
  const body = await exp.json();
  t.check("export: resumes are listed without internal storage paths", exp.status() === 200 && Array.isArray(body.data.resumes) && body.data.resumes.length === 1 && !("storage_path" in body.data.resumes[0]), JSON.stringify(body.data.resumes));
  t.check("export: has the community sections", ["community_posts", "community_comments", "community_likes", "community_bookmarks", "community_reports_you_sent"].every((k) => k in body.data));
  if (hasCommunity) t.check("export: Asha's post and comment are in it", body.data.community_posts.length === 1 && body.data.community_comments.length === 1, JSON.stringify([body.data.community_posts?.length, body.data.community_comments?.length]));
  t.check("before: all three files can be downloaded", (await Promise.all([status(urlMain), status(urlOrphan), status(urlBy)])).every((s) => s === 200));

  // ============================== refusals: nothing changes ==============================
  const focusIs = (page, id) => page.waitForFunction((x) => document.activeElement?.id === x, id, { timeout: 4000 }).then(() => true, () => false);
  t.check("the form opens and the phrase box has the focus", (await openForm(page)) && (await focusIs(page, "del-phrase")));
  await page.screenshot({ path: `${SHOTS}/delete-form.png`, fullPage: false });
  await submit(page);
  await page.getByText(/exactly to confirm/).waitFor({ timeout: 8000 }).catch(() => {});
  t.check("empty phrase: refused with the phrase to type", (await page.getByText(/exactly to confirm/).count()) >= 1);
  await fillPhrase(page, "delete my acount"); await fillPassword(page, PASSWORD); await submit(page);
  await page.getByText(/exactly to confirm/).waitFor({ timeout: 8000 }).catch(() => {});
  t.check("a typo in the phrase: refused", (await page.getByText(/exactly to confirm/).count()) >= 1);
  await fillPhrase(page, "Delete My Account"); await fillPassword(page, ""); await submit(page);
  await page.getByText("Enter your password to confirm.").waitFor({ timeout: 8000 }).catch(() => {});
  t.check("right phrase, no password: refused", (await page.getByText("Enter your password to confirm.").count()) === 1);
  await fillPassword(page, "not-the-password"); await submit(page);
  await page.getByText(/That password is not correct/).waitFor({ timeout: 8000 }).catch(() => {});
  t.check("wrong password: refused", (await page.getByText(/That password is not correct/).count()) === 1);
  t.check("after four refusals the account, the files and the data are all still there", (await exists(asha.id)) && (await files(asha)) === 2 && (await n("select count(*)::int as n from applications where student_id = $1", [asha.id])) === 1);
  t.check("...and the files are still downloadable: the password is checked BEFORE any file is removed", (await status(urlMain)) === 200 && (await status(urlOrphan)) === 200);
  t.check("...and no counter row was written", (await counter()).length === 0);
  await page.getByRole("button", { name: "Cancel" }).click();
  t.check("Cancel closes the form and puts the focus back on the button", (await page.locator("#del-phrase").count()) === 0 && (await focusIs(page, "delete-open")));
  await openForm(page);
  t.check("opening it again shows an empty form with no old message", (await page.locator("#del-phrase").inputValue()) === "" && (await page.locator("#del-password").inputValue()) === "" && (await page.getByText(/not correct|exactly to confirm/).count()) === 0);

  // ============================== the deletion ==============================
  await fillPhrase(page, "delete my account"); await fillPassword(page, PASSWORD); await submit(page);
  await page.waitForURL("**/account-deleted", { timeout: 30000 }).catch(() => {});
  t.check("success: the browser lands on the goodbye page", new URL(page.url()).pathname === "/account-deleted", page.url());
  t.check("the goodbye page says it", (await page.getByRole("heading", { level: 1 }).innerText().catch(() => "")) === "Your account has been deleted");
  t.check("the goodbye page is kept out of search engines", (await page.locator('meta[name="robots"]').getAttribute("content").catch(() => "")) === "noindex, nofollow");
  t.check("the account is gone", !(await exists(asha.id)));
  const rows = async (table, col) => n(`select count(*)::int as n from ${table} where ${col} = $1`, [asha.id]);
  t.check("her profile, applications, saved jobs and resume rows are gone", (await rows("profiles", "id")) + (await rows("student_profiles", "profile_id")) + (await rows("applications", "student_id")) + (await rows("saved_jobs", "student_id")) + (await rows("resumes", "student_id")) === 0);
  if (hasCommunity) t.check("her community posts and comments are gone; the bystander's post stays", (await rows("community_posts", "author_id")) + (await rows("community_comments", "author_id")) === 0 && (await n("select count(*)::int as n from community_posts where id = $1", [postBy])) === 1);
  t.check("both of her files are gone from storage (the one with a row and the one without)", (await files(asha)) === 0);
  t.check("...and the file BYTES are gone: links made before the deletion no longer work", (await status(urlMain)) === 404 && (await status(urlOrphan)) === 404);
  t.check("the bystander is untouched: account, application, resume row, file, link", (await exists(by.id)) && (await n("select count(*)::int as n from applications where student_id = $1", [by.id])) === 1 && (await n("select count(*)::int as n from resumes where student_id = $1", [by.id])) === 1 && (await files(by)) === 1 && (await status(urlBy)) === 200);
  t.check("the employer, the company and the listing are untouched", (await exists(emp.id)) && (await n("select count(*)::int as n from jobs where id = $1 and status = 'published'", [job])) === 1);
  t.check("one counter row, and it only says 'student'", JSON.stringify(await counter()) === JSON.stringify(["student"]), JSON.stringify(await counter()));
  const left = (await ctx.cookies()).filter((c) => c.name.startsWith("sb-"));
  t.check("the sign-in cookie is cleared", left.length === 0, JSON.stringify(left.map((c) => c.name)));
  await page.goto(`${BASE}/student`);
  t.check("this browser can no longer open student pages", new URL(page.url()).pathname === "/login", page.url());
  await page.goBack().catch(() => {}); await page.goBack().catch(() => {}); await page.waitForTimeout(1500); await settle(page);
  t.check("the Back button shows no page of the deleted account", !new URL(page.url()).pathname.startsWith("/student"), page.url());
  t.check("no console errors on the way", errs.length === 0, errs.join(" | "));
  await ctx.close();

  // ---- somebody holding the OLD session (copied cookie, old token) gets nothing ----
  ctx = await browser.newContext(); await ctx.addCookies([{ name: COOKIE_NAME, value: oldAshaCookie, url: BASE }]); page = await ctx.newPage();
  await page.goto(`${BASE}/student/settings`);
  t.check("the old cookie opens nothing (sent to the login page)", new URL(page.url()).pathname === "/login", page.url());
  t.check("the old cookie gets no data export", (await page.request.get(`${BASE}/api/account/export`)).status() === 401);
  await ctx.close();
  const again = await rpcDelete(oldAshaToken);
  t.check("the old token (still valid for an hour) cannot call the deletion again", again.status >= 400 && again.body?.code === "42501" && (await counter()).length === 1, JSON.stringify(again));
  ctx = await browser.newContext(); page = await ctx.newPage(); await page.goto(`${BASE}/login`); await settle(page);
  await page.locator("#email").fill(asha.email); await page.locator("#password").fill(PASSWORD); await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForTimeout(2500);
  t.check("the old e-mail and password no longer log in", new URL(page.url()).pathname === "/login" && (await page.locator('[role="alert"]').filter({ hasText: /./ }).count()) >= 1, page.url());
  await ctx.close();

  // ============================== anonymous and employer: refused ==============================
  const anon = await rpcDelete("sb_publishable_local_anon_key_for_tests");
  t.check("a logged-out call is refused", anon.status >= 400 && /permission denied|42501/.test(JSON.stringify(anon.body)), JSON.stringify(anon));
  const asEmployer = await rpcDelete((await mint(emp.email)).access_token);
  t.check("an employer's call is refused and the employer is still there", asEmployer.status >= 400 && asEmployer.body?.code === "42501" && (await exists(emp.id)), JSON.stringify(asEmployer));
  ctx = await context(browser, emp.email); page = await ctx.newPage();
  await openSecurity(page, "employer");
  t.check("employer: no self-service delete, a contact link instead", (await page.getByRole("button", { name: /Delete my account/ }).count()) === 0 && (await page.getByRole("link", { name: "Contact us to delete my account" }).count()) === 1);
  await ctx.close();

  // ============================== the safety net: a file the app cannot see ==============================
  ctx = await context(browser, nested.email); page = await ctx.newPage();
  await openSecurity(page); await openForm(page);
  await fillPhrase(page, "delete my account"); await fillPassword(page, PASSWORD); await submit(page);
  await page.getByText(/could not remove all your resume files/).waitFor({ timeout: 15000 }).catch(() => {});
  t.check("a hidden file stops the deletion with a clear message", (await page.getByText(/could not remove all your resume files, so your account was not deleted/).count()) === 1);
  t.check("...the account is still there, and nothing was counted", (await exists(nested.id)) && (await counter()).length === 1);
  t.check("...the visible file was already removed (files go first), the hidden one is what blocked it", (await files(nested)) === 1 && (await n("select count(*)::int as n from storage.objects where name = $1", [`${nested.id}/sub/deep.pdf`])) === 1);
  await q("delete from storage.objects where name = $1", [`${nested.id}/sub/deep.pdf`]); // an operator cleans up the odd file
  await submit(page);
  await page.waitForURL("**/account-deleted", { timeout: 30000 }).catch(() => {});
  t.check("after the odd file is gone the same form works", new URL(page.url()).pathname === "/account-deleted" && !(await exists(nested.id)) && (await counter()).length === 2, page.url());
  await ctx.close();

  // ============================== Google-only account: the phrase is enough ==============================
  ctx = await context(browser, gg.email); page = await ctx.newPage();
  await openSecurity(page); await openForm(page);
  t.check("Google-only: there is no password box", (await page.locator("#del-password").count()) === 0);
  await submit(page);
  await page.getByText(/exactly to confirm/).waitFor({ timeout: 8000 }).catch(() => {});
  t.check("Google-only: still needs the phrase", (await page.getByText(/exactly to confirm/).count()) >= 1 && (await exists(gg.id)));
  await fillPhrase(page, "DELETE MY ACCOUNT"); await submit(page);
  await page.waitForURL("**/account-deleted", { timeout: 30000 }).catch(() => {});
  t.check("Google-only: the phrase alone deletes the account", new URL(page.url()).pathname === "/account-deleted" && !(await exists(gg.id)) && (await counter()).length === 3, page.url());
  await ctx.close();

  // ============================== accessibility of the open form, then the rate limit ==============================
  for (const mode of [{ name: "light", colorScheme: "light", viewport: { width: 1280, height: 900 } }, { name: "dark", colorScheme: "dark", viewport: { width: 1280, height: 900 } }, { name: "phone", colorScheme: "light", viewport: { width: 390, height: 844 } }]) {
    ctx = await context(browser, rl.email, { colorScheme: mode.colorScheme, viewport: mode.viewport }); page = await ctx.newPage();
    await openSecurity(page); await openForm(page);
    await page.screenshot({ path: `${SHOTS}/delete-form-${mode.name}.png` });
    const bad = seriousOnly(await axeViolations(page));
    t.check(`axe (${mode.name}): the open delete form has no serious problems`, bad.length === 0, describeViolations(bad));
    await ctx.close();
  }
  ctx = await context(browser, rl.email); page = await ctx.newPage();
  await openSecurity(page); await openForm(page);
  await fillPhrase(page, "delete my account"); await fillPassword(page, "wrong-password-1");
  for (let i = 1; i <= 6; i++) { await submit(page); await page.waitForTimeout(700); }
  await page.getByText(/too often/).waitFor({ timeout: 15000 }).catch(() => {});
  t.check("the sixth wrong-password try is blocked by the rate limit", (await page.getByText(/You are doing that too often/).count()) === 1);
  t.check("...and the account is untouched", (await exists(rl.id)) && (await counter()).length === 3);
  await ctx.close();
} finally {
  await browser.close();
  await cleanup();
  await db.end();
}
process.exit(t.done() ? 0 : 1);
