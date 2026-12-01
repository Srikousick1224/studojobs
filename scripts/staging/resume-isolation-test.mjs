#!/usr/bin/env node
// RESUME ISOLATION CHECK. Run it against STAGING (never production), and against the local stand-in while developing.
//
// The question it answers, with two real accounts and the real Storage API:
//   "Can one student read, replace, delete or list another student's resume file? Can a visitor who is not signed in?"
// Expected answer: NO to all of them. A student can only use files inside their own folder (resumes/<their user id>/...).
// The database policies are proven by the SQL tests in this repo; this script proves the same thing on the REAL service,
// where Storage itself (not just our policies) decides, which no local test can show.
//
// It needs two test students that already exist in the project you point it at (create them in the staging site as two
// ordinary student accounts). Nothing is read from or written to anybody else's folder. Files it creates are named
// "isolation-test-<random>.pdf" and are removed at the end, even when a check fails; the end of the report says whether
// anything was left behind.
//
// Settings come from environment variables, so no password lands in your shell history or in a file:
//   SUPABASE_URL                e.g. https://<your-staging-ref>.supabase.co
//   SUPABASE_PUBLISHABLE_KEY    the publishable (public) key of that project
//   TEST_USER_A_EMAIL, TEST_USER_A_PASSWORD, TEST_USER_B_EMAIL, TEST_USER_B_PASSWORD
//   CONFIRM_STAGING=yes         required for any address that is not this computer: you are saying "this is staging, not production"
//   PRODUCTION_SUPABASE_URL     optional safety net: if it points at the same project as SUPABASE_URL the script refuses to run
//   BUCKET                      optional, default "resumes"
// Run:  node scripts/staging/resume-isolation-test.mjs
// Exit code: 0 = every check passed, 1 = at least one check FAILED (a real leak or a real fault), 2 = not run (settings or sign-in problem).
// It never prints a password, a key or a token.
import { randomUUID } from "node:crypto";

const env = (k) => (process.env[k] ?? "").trim();
const BASE = env("SUPABASE_URL").replace(/\/+$/, "");
const KEY = env("SUPABASE_PUBLISHABLE_KEY");
const BUCKET = env("BUCKET") || "resumes";
const need = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "TEST_USER_A_EMAIL", "TEST_USER_A_PASSWORD", "TEST_USER_B_EMAIL", "TEST_USER_B_PASSWORD"];

function stop(message) { console.error(`NOT RUN: ${message}`); process.exit(2); }
const missing = need.filter((k) => !env(k));
if (missing.length) stop(`these settings are missing: ${missing.join(", ")}. Read the top of this file for what each one is.`);
let host;
try { host = new URL(BASE).host; } catch { stop("SUPABASE_URL is not a valid web address."); }
const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
if (!isLocal && env("CONFIRM_STAGING") !== "yes") stop(`${host} is not this computer. Set CONFIRM_STAGING=yes to confirm that it is the STAGING project (this script uploads and deletes small test files).`);
if (env("PRODUCTION_SUPABASE_URL")) {
  try { if (new URL(env("PRODUCTION_SUPABASE_URL")).host === host) stop("SUPABASE_URL is the same project as PRODUCTION_SUPABASE_URL. This script must never run against production."); } catch { stop("PRODUCTION_SUPABASE_URL is not a valid web address."); }
}
if (env("TEST_USER_A_EMAIL").toLowerCase() === env("TEST_USER_B_EMAIL").toLowerCase()) stop("The two test students must be two different accounts.");

const mask = (email) => email.replace(/^(.).*(@.*)$/, "$1***$2");
const sleepless = (ms) => AbortSignal.timeout(ms);
const keyIsJwt = KEY.startsWith("eyJ");
const anonHeaders = () => ({ apikey: KEY, ...(keyIsJwt ? { Authorization: `Bearer ${KEY}` } : {}) });
const userHeaders = (token) => ({ apikey: KEY, Authorization: `Bearer ${token}` });

async function call(method, path, { headers = {}, body, json } = {}) {
  try {
    const res = await fetch(`${BASE}${path}`, {
      method, signal: sleepless(30000), redirect: "manual",
      headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: json !== undefined ? JSON.stringify(json) : body,
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    let parsed = null;
    try { parsed = JSON.parse(bytes.toString("utf8")); } catch { /* not JSON: a file or an empty body */ }
    return { status: res.status, ok: res.ok, bytes, json: parsed, text: bytes.toString("utf8", 0, 2000) };
  } catch (e) {
    return { status: 0, ok: false, bytes: Buffer.alloc(0), json: null, text: `request failed: ${e?.name ?? "error"}` };
  }
}

async function signIn(email, password) {
  const r = await call("POST", "/auth/v1/token?grant_type=password", { headers: { apikey: KEY }, json: { email, password } });
  if (!r.ok || !r.json?.access_token || !r.json?.user?.id) stop(`could not sign in ${mask(email)} (HTTP ${r.status}). Check the email and password, and that the account exists in this project.`);
  return { token: r.json.access_token, id: r.json.user.id };
}

const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
const upload = (who, path, { mime = "application/pdf", bytes, upsert = false } = {}) =>
  call("POST", `/storage/v1/object/${BUCKET}/${enc(path)}`, { headers: { ...(who ? userHeaders(who.token) : anonHeaders()), "Content-Type": mime, "x-upsert": upsert ? "true" : "false" }, body: bytes });
const list = (who, folder) => call("POST", `/storage/v1/object/list/${BUCKET}`, { headers: who ? userHeaders(who.token) : anonHeaders(), json: { prefix: folder, limit: 100, offset: 0 } });
const sign = (who, path) => call("POST", `/storage/v1/object/sign/${BUCKET}/${enc(path)}`, { headers: who ? userHeaders(who.token) : anonHeaders(), json: { expiresIn: 60 } });
const download = (who, path) => call("GET", `/storage/v1/object/authenticated/${BUCKET}/${enc(path)}`, { headers: who ? userHeaders(who.token) : anonHeaders() });
const downloadPublic = (path) => call("GET", `/storage/v1/object/public/${BUCKET}/${enc(path)}`, { headers: anonHeaders() });
const remove = (who, paths) => call("DELETE", `/storage/v1/object/${BUCKET}`, { headers: who ? userHeaders(who.token) : anonHeaders(), json: { prefixes: paths } });
const signedFetch = (signedURL) => {
  const u = String(signedURL);
  const full = /^https?:/.test(u) ? u : u.startsWith("/storage/v1") ? `${BASE}${u}` : `${BASE}/storage/v1${u.startsWith("/") ? "" : "/"}${u}`;
  return fetch(full, { signal: sleepless(30000) }).then(async (r) => ({ status: r.status, ok: r.ok, bytes: Buffer.from(await r.arrayBuffer()) }));
};

const results = [];
const check = (name, pass, detail = "") => { results.push({ name, pass }); console.log(`  ${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : `  -> ${detail}`}`); };
const names = (r) => (Array.isArray(r.json) ? r.json.map((o) => o?.name).filter(Boolean) : []);
/** "blocked" = the service refused (any non-2xx answer), or answered 2xx with nothing of the file in it. */
const leaks = (r, nonce) => r.bytes.toString("latin1").includes(nonce);

console.log(`Resume isolation check against ${host}, bucket "${BUCKET}"`);
const A = await signIn(env("TEST_USER_A_EMAIL"), env("TEST_USER_A_PASSWORD"));
const B = await signIn(env("TEST_USER_B_EMAIL"), env("TEST_USER_B_PASSWORD"));
if (A.id === B.id) stop("Both sign-ins returned the same account.");
console.log(`  signed in: student A (${mask(env("TEST_USER_A_EMAIL"))}) and student B (${mask(env("TEST_USER_B_EMAIL"))})`);

const nonce = randomUUID();
const fileName = `isolation-test-${nonce}.pdf`;
const pathA = `${A.id}/${fileName}`, pathB = `${B.id}/${fileName}`;
const content = Buffer.from(`%PDF-1.4\n% StudoJob isolation test ${nonce}\n%%EOF\n`);
const touched = { A: new Set(), B: new Set() };

try {
  // ---- each student can use their own folder -------------------------------------------------------------------------------------------------------
  const upA = await upload(A, pathA, { bytes: content }); touched.A.add(pathA);
  check("A can upload a PDF into A's own folder", upA.ok, `HTTP ${upA.status} ${upA.text.slice(0, 160)}`);
  const upB = await upload(B, pathB, { bytes: content }); touched.B.add(pathB);
  check("B can upload a PDF into B's own folder", upB.ok, `HTTP ${upB.status} ${upB.text.slice(0, 160)}`);
  if (!upA.ok || !upB.ok) throw new Error("setup failed: the students cannot upload into their own folders, so the other checks would prove nothing");
  check("A sees the file when listing A's own folder", names(await list(A, A.id)).includes(fileName));
  const own = await download(A, pathA);
  check("A can download A's own file, byte for byte", own.ok && own.bytes.equals(content), `HTTP ${own.status}`);
  const ownSigned = await sign(A, pathA);
  const viaLink = ownSigned.ok && ownSigned.json?.signedURL ? await signedFetch(ownSigned.json.signedURL) : null;
  check("A can make a short-lived link to A's own file, and the link serves the same bytes", !!viaLink && viaLink.ok && viaLink.bytes.equals(content), `HTTP ${ownSigned.status}`);

  // ---- B tries to reach A's file in every way ------------------------------------------------------------------------------------------------------
  const bSign = await sign(B, pathA);
  check("B cannot make a link to A's file", !bSign.ok && !bSign.json?.signedURL, `HTTP ${bSign.status} ${bSign.text.slice(0, 160)}`);
  const bDown = await download(B, pathA);
  check("B cannot download A's file", !bDown.ok && !leaks(bDown, nonce), `HTTP ${bDown.status}`);
  const bList = await list(B, A.id);
  check("B sees nothing when listing A's folder", names(bList).length === 0 && !leaks(bList, fileName), `HTTP ${bList.status} ${bList.text.slice(0, 160)}`);
  const bUpIntoA = await upload(B, `${A.id}/planted-by-b-${nonce}.pdf`, { bytes: content }); touched.B.add(`${A.id}/planted-by-b-${nonce}.pdf`);
  check("B cannot upload a file into A's folder", !bUpIntoA.ok, `HTTP ${bUpIntoA.status} ${bUpIntoA.text.slice(0, 160)}`);
  const bOverwrite = await upload(B, pathA, { bytes: Buffer.from(`%PDF-1.4\n% overwritten by B ${nonce}\n`), upsert: true });
  check("B cannot overwrite A's file", !bOverwrite.ok, `HTTP ${bOverwrite.status} ${bOverwrite.text.slice(0, 160)}`);
  await remove(B, [pathA]); // the answer is not the point: what matters is that A's file is still there afterwards
  const stillThere = await download(A, pathA);
  check("A's file is unchanged after B tried to overwrite and delete it", stillThere.ok && stillThere.bytes.equals(content), `HTTP ${stillThere.status}`);
  const trickPath = `${B.id}/../${A.id}/trick-${nonce}.pdf`;
  const trick = await upload(B, trickPath, { bytes: content }); touched.B.add(trickPath);
  const aAfterTrick = names(await list(A, A.id));
  check("B cannot reach A's folder with a ../ path trick", !aAfterTrick.includes(`trick-${nonce}.pdf`), `HTTP ${trick.status}`);

  // ---- a visitor who is not signed in ------------------------------------------------------------------------------------------------------------
  const anonDown = await download(null, pathA);
  check("a visitor who is not signed in cannot download A's file", !anonDown.ok && !leaks(anonDown, nonce), `HTTP ${anonDown.status}`);
  const anonPublic = await downloadPublic(pathA);
  check("the public web address of A's file does not work (the bucket is private)", !anonPublic.ok && !leaks(anonPublic, nonce), `HTTP ${anonPublic.status}`);
  const anonList = await list(null, A.id);
  check("a visitor who is not signed in sees nothing when listing A's folder", names(anonList).length === 0, `HTTP ${anonList.status}`);
  const anonUp = await upload(null, `${A.id}/anon-${nonce}.pdf`, { bytes: content }); touched.A.add(`${A.id}/anon-${nonce}.pdf`);
  check("a visitor who is not signed in cannot upload", !anonUp.ok, `HTTP ${anonUp.status}`);

  // ---- and the other way round, so the rule is shown to be the same for both ---------------------------------------------------------------------------
  const aSign = await sign(A, pathB);
  check("A cannot make a link to B's file", !aSign.ok && !aSign.json?.signedURL, `HTTP ${aSign.status}`);
  const aDown = await download(A, pathB);
  check("A cannot download B's file", !aDown.ok && !leaks(aDown, nonce), `HTTP ${aDown.status}`);

  // ---- what a student may upload ---------------------------------------------------------------------------------------------------------------------
  const html = await upload(A, `${A.id}/not-a-resume-${nonce}.html`, { mime: "text/html", bytes: Buffer.from("<script>alert(1)</script>") }); touched.A.add(`${A.id}/not-a-resume-${nonce}.html`);
  check("an HTML file is refused (only PDF and Word resumes are allowed)", !html.ok, `HTTP ${html.status} ${html.text.slice(0, 160)}`);
  const huge = await upload(A, `${A.id}/too-big-${nonce}.pdf`, { bytes: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(5 * 1024 * 1024 + 1024, 0x20)]) }); touched.A.add(`${A.id}/too-big-${nonce}.pdf`);
  check("a file over 5 MB is refused", !huge.ok, `HTTP ${huge.status} ${huge.text.slice(0, 160)}`);
} catch (e) {
  check(`the check could run to the end (${e.message})`, false);
} finally {
  // ---- clean up: each student removes only what they created in their own folder ----------------------------------------------------------------------
  const leftovers = [];
  for (const [who, key] of [[A, "A"], [B, "B"]]) {
    const own = [...touched[key]].filter((p) => p.startsWith(`${who.id}/`) && !p.includes("/../"));
    if (own.length) await remove(who, own);
    const after = names(await list(who, who.id)).filter((n) => n.includes(nonce));
    if (after.length) leftovers.push(...after.map((n) => `${key}: ${n}`));
  }
  // B's attempts that were refused should not exist, but if one slipped into A's folder, say so loudly.
  const planted = names(await list(A, A.id)).filter((n) => n.includes(nonce) && n !== fileName);
  console.log(leftovers.length === 0 && planted.length === 0 ? "  clean-up: nothing was left behind" : `  clean-up PROBLEM: left behind -> ${[...leftovers, ...planted.map((n) => `A's folder: ${n}`)].join(", ")}`);
  if (leftovers.length || planted.length) results.push({ name: "clean-up", pass: false });
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (failed.length) console.log("FAILED: " + failed.map((f) => f.name).join(" | "));
process.exit(failed.length ? 1 : 0);
