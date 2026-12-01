// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// Operations basics of a NON-production copy: /api/health (200 when the database answers, 503 when it does not, never leaks anything),
// the warning banner on static and signed-in pages, and the "stay out" signals for search engines (meta tag, header, robots.txt).
// This stack is started with NEXT_PUBLIC_APP_ENV=local (scripts/dev/run-local.sh). The opposite case, a production build, is
// checked by scripts/dev/e2e/production-mode.mjs.
// It stops the stand-in for a moment (to prove the 503) and starts it again before it ends, even when a check fails.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { axeViolations, BASE, context, describeViolations, launch, seriousOnly, tracker, watch } from "./helpers.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const t = tracker();
const STANDIN = "http://localhost:54331";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(500); } return false; };
const standinUp = async () => { try { return (await fetch(`${STANDIN}/__health`)).ok; } catch { return false; } };
async function startStandin() {
  if (await standinUp()) return;
  const child = spawn(process.execPath, ["scripts/dev/local-supabase.mjs"], { cwd: ROOT, detached: true, stdio: "ignore", env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" } });
  child.unref();
  if (!(await until(standinUp, 30000))) throw new Error("the stand-in did not start again");
}
const getHealth = async (init) => {
  const r = await fetch(`${BASE}/api/health`, { redirect: "manual", ...init });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, headers: r.headers, text, json };
};
const BANNER = "Local test copy of StudoJob. Practice data only.";

const browser = await launch();
try {
  // ---- /api/health: the happy path --------------------------------------------------------------------------------------------------------------
  const h = await getHealth();
  t.check("health: 200 with ok=true and database 'ok'", h.status === 200 && h.json?.ok === true && h.json?.database === "ok", h.text);
  t.check("health: exactly the fields app, database, environment, ok, release, time", JSON.stringify(Object.keys(h.json ?? {}).sort()) === JSON.stringify(["app", "database", "environment", "ok", "release", "time"]), h.text);
  t.check("health: says which copy this is (local) and which app", h.json?.environment === "local" && h.json?.app === "studojob", h.text);
  t.check("health: the time is the present moment (ISO, within a minute)", Math.abs(Date.now() - Date.parse(h.json?.time ?? "")) < 60000, h.json?.time);
  t.check("health: never cached (Cache-Control: no-store) and asks search engines to ignore it", /no-store/.test(h.headers.get("cache-control") ?? "") && /noindex/.test(h.headers.get("x-robots-tag") ?? ""));
  t.check("health: tells nothing about the setup (no address, key, database or host words)", !/54331|localhost|sb_publishable|postgres|supabase|password|secret/i.test(h.text), h.text);
  const head = await fetch(`${BASE}/api/health`, { method: "HEAD" });
  t.check("health: HEAD works for monitors that use it (200, no body)", head.status === 200 && (await head.text()) === "", String(head.status));
  const withCookie = await getHealth({ headers: { cookie: "sb-localhost-auth-token=garbage-that-is-not-a-session" } });
  t.check("health: does not depend on any login cookie, and sets no cookie", withCookie.status === 200 && !withCookie.headers.get("set-cookie"), `${withCookie.status} ${withCookie.headers.get("set-cookie")}`);
  const post = await fetch(`${BASE}/api/health`, { method: "POST" });
  t.check("health: only GET and HEAD are allowed (POST is refused)", post.status === 405, String(post.status));

  // ---- the banner -------------------------------------------------------------------------------------------------------------------------------
  const anon = await context(browser, null);
  const page = await anon.newPage();
  const errs = watch(page);
  const bannerOn = async (p, path) => {
    await p.goto(`${BASE}${path}`);
    await p.locator("main, h1").first().waitFor({ timeout: 20000 });
    const notes = p.locator('[role="note"][data-environment]');
    return { count: await notes.count(), text: (await notes.first().innerText().catch(() => "")).trim(), env: await notes.first().getAttribute("data-environment").catch(() => null) };
  };
  for (const path of ["/", "/about", "/login", "/jobs"]) {
    const b = await bannerOn(page, path);
    t.check(`banner: ${path} shows exactly one banner saying "${BANNER}"`, b.count === 1 && b.text === BANNER && b.env === "local", JSON.stringify(b));
  }
  const studentCtx = await context(browser, "student@test.local");
  const sp = await studentCtx.newPage();
  const sb = await bannerOn(sp, "/student");
  t.check("banner: a signed-in student's dashboard shows it too", sb.count === 1 && sb.text === BANNER, JSON.stringify(sb));
  const adminCtx = await context(browser, "admin@test.local");
  const ap = await adminCtx.newPage();
  const ab = await bannerOn(ap, "/admin");
  t.check("banner: the admin area shows it too", ab.count === 1 && ab.text === BANNER, JSON.stringify(ab));
  t.check("banner: it is plain text, so it adds nothing to the keyboard tab order", (await page.locator('[role="note"][data-environment] a, [role="note"][data-environment] button').count()) === 0);
  t.check("no console errors on these pages", errs.length === 0, errs.join(" | "));

  // ---- accessibility of the banner (light, dark, phone) ------------------------------------------------------------------------------------------
  for (const mode of [{ name: "light", colorScheme: "light", viewport: { width: 1280, height: 900 } }, { name: "dark", colorScheme: "dark", viewport: { width: 1280, height: 900 } }, { name: "phone", colorScheme: "light", viewport: { width: 390, height: 844 } }]) {
    const c = await context(browser, null, { colorScheme: mode.colorScheme, viewport: mode.viewport });
    const p = await c.newPage();
    await p.goto(`${BASE}/`);
    await p.locator('[role="note"][data-environment]').waitFor({ timeout: 20000 }).catch(() => {}); // a missing banner is reported by the checks above, not as a crash
    const bad = seriousOnly(await axeViolations(p));
    t.check(`accessibility scan with the banner (${mode.name}): no serious or critical problems`, bad.length === 0, describeViolations(bad));
    if (mode.name === "phone") t.check("phone width: the banner wraps and the page does not scroll sideways", !(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)));
    await c.close();
  }

  // ---- "stay out" signals for search engines -------------------------------------------------------------------------------------------------------
  const home = await fetch(`${BASE}/`);
  const html = await home.text();
  t.check("search engines: the home page has <meta name=robots content='noindex, nofollow'>", /<meta[^>]+name="robots"[^>]+content="noindex, nofollow"/.test(html) || /<meta[^>]+content="noindex, nofollow"[^>]+name="robots"/.test(html));
  t.check("search engines: every response carries X-Robots-Tag: noindex, nofollow", /noindex, nofollow/.test(home.headers.get("x-robots-tag") ?? ""), home.headers.get("x-robots-tag"));
  const robots = await (await fetch(`${BASE}/robots.txt`)).text();
  t.check("search engines: robots.txt blocks the whole site and offers no sitemap", /^Disallow: \/$/m.test(robots) && !/Sitemap:/i.test(robots) && !/^Allow:/m.test(robots), robots);

  // ---- when the database is gone, health says 503 (and still says nothing about why) -------------------------------------------------------------------
  try {
    if (process.platform === "win32") {
      // Windows has no pkill: stop whatever listens on the stand-in's port.
      spawnSync("powershell", ["-NoProfile", "-Command", "Get-NetTCPConnection -LocalPort 54331 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }"]);
    } else {
      spawnSync("pkill", ["-f", "local-supabase.mjs"]); // no shell: a shell command line would contain the pattern and kill itself
    }
    t.check("the stand-in is really stopped for this check", await until(async () => !(await standinUp()), 10000));
    // The answer is remembered for 10 seconds, so the first calls may still say "ok". Wait for the memory to expire.
    let down = null;
    const wentDown = await until(async () => { down = await getHealth(); return down.status === 503; }, 30000);
    t.check("health: with the database gone it answers 503, ok=false, database 'unavailable'", wentDown && down.json?.ok === false && down.json?.database === "unavailable", down?.text);
    t.check("health: the failure answer is just as quiet (no address, no error text)", !/54331|localhost|ECONNREFUSED|fetch failed|supabase|postgres/i.test(down?.text ?? ""), down?.text);
    t.check("health: the 503 is not cached either", /no-store/.test(down?.headers.get("cache-control") ?? ""));
    const nonHealthStillServed = await fetch(`${BASE}/about`);
    t.check("the rest of the site still answers while the database is down (the app itself is up)", nonHealthStillServed.status === 200, String(nonHealthStillServed.status));
  } finally {
    await startStandin();
  }
  let back = null;
  const recovered = await until(async () => { back = await getHealth(); return back.status === 200; }, 30000);
  t.check("health: once the database is back it answers 200 again", recovered && back.json?.database === "ok", back?.text);
} finally {
  await startStandin().catch(() => {});
  await browser.close();
}
process.exit(t.done() ? 0 : 1);
