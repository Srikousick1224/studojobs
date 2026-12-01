// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// The opposite of ops.mjs: the app must be running as a PRODUCTION build (NEXT_PUBLIC_APP_ENV=production, see ci-e2e.sh phase C).
// A production copy must show NO banner anywhere (not even on pages built ahead of time), must be open to search engines, and must
// say "production" in /api/health. If this ever fails, real students would see "Practice data only" or Google would not list the site.
import { BASE, context, launch, tracker } from "./helpers.mjs";

const t = tracker();
const get = async (path) => { const r = await fetch(`${BASE}${path}`, { redirect: "manual" }); return { status: r.status, headers: r.headers, text: await r.text() }; };

const health = await get("/api/health");
const hj = (() => { try { return JSON.parse(health.text); } catch { return null; } })();
t.check("health says environment 'production' and database 'ok'", health.status === 200 && hj?.environment === "production" && hj?.database === "ok", health.text);

for (const path of ["/", "/about", "/login", "/jobs"]) {
  const r = await get(path);
  t.check(`${path}: status 200`, r.status === 200, String(r.status));
  t.check(`${path}: no environment banner in the page`, !/data-environment=/.test(r.text) && !/Practice data only/.test(r.text));
  t.check(`${path}: not marked noindex (meta tag or header)`, !/name="robots"[^>]*noindex|noindex[^>]*name="robots"/.test(r.text) && !/noindex/i.test(r.headers.get("x-robots-tag") ?? ""), r.headers.get("x-robots-tag") ?? "");
}

const robots = (await get("/robots.txt")).text;
t.check("robots.txt allows the public site and names the sitemap", /^Allow: \/$/m.test(robots) && /Sitemap: /i.test(robots), robots);
t.check("robots.txt does not block the whole site", !/^Disallow: \/$/m.test(robots), robots);
t.check("robots.txt still keeps crawlers out of the private areas", ["/student", "/employer", "/admin"].every((p) => new RegExp(`^Disallow: ${p}$`, "m").test(robots)), robots);

const browser = await launch();
try {
  for (const [email, path] of [["student@test.local", "/student"], ["admin@test.local", "/admin"]]) {
    const ctx = await context(browser, email);
    const page = await ctx.newPage();
    await page.goto(`${BASE}${path}`);
    await page.locator("main, h1").first().waitFor({ timeout: 20000 });
    t.check(`signed in as ${email.split("@")[0]}: ${path} shows no banner`, (await page.locator('[role="note"][data-environment]').count()) === 0 && (await page.getByText("Practice data only").count()) === 0);
    await ctx.close();
  }
} finally {
  await browser.close();
}
process.exit(t.done() ? 0 : 1);
