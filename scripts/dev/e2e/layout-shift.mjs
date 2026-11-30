// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// Layout shift on the public pages. The plan's performance budget is a layout shift below 0.1, but Lighthouse takes ONE sample per
// page and the shift only happens when the first paint comes BEFORE the streamed part of the page. That made the gate pass or fail by
// luck (on 2026-11-22 /companies shifted by 0.2-0.64 in about 4 of 10 loads). So this journey makes the data slow on purpose (stand-in
// switch POST /__latency): the streamed part then always arrives after the first paint, and every public page is measured on a desktop
// and a phone screen. It always puts the latency back to 0, even when a check fails.
import pg from "pg";
import { BASE, launch, tracker } from "./helpers.mjs";

const STANDIN = process.env.STANDIN_URL ?? "http://127.0.0.1:54331";
const LATENCY_MS = 1000; // data answers late: after the first paint, before we stop watching
const SETTLE_MS = 2600;
const BUDGET = 0.08; // the plan's budget is 0.1; the margin is for the difference between this measurement and Lighthouse's. Clean pages measure about 0

const t = tracker();
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const company = (await db.query("select slug from companies where slug like 'demo-%' order by slug limit 1")).rows[0]?.slug;
const job = (await db.query("select id from jobs where status = 'published' order by created_at limit 1")).rows[0]?.id;
await db.end();
t.check("fixtures: a company and a published listing exist to open", Boolean(company && job), `company=${company} job=${job}`);

const setLatency = (ms) => fetch(`${STANDIN}/__latency`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ms }) }).then((r) => r.json());

const PAGES = [
  "/", "/jobs", "/internships", "/companies", "/community", "/resources", "/about",
  `/companies/${company}`, `/jobs/${job}`, `/report?company=${company}`,
];
const SCREENS = [
  { name: "desktop", viewport: { width: 1350, height: 940 } },
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true },
];

async function measure(browser, screen, path) {
  const ctx = await browser.newContext({ viewport: screen.viewport, isMobile: screen.isMobile ?? false, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.hadRecentInput) continue;
        window.__shifts.push({
          at: Math.round(e.startTime), value: e.value,
          nodes: (e.sources || []).map((s) => (s.node ? `${s.node.nodeName.toLowerCase()}${s.node.id ? "#" + s.node.id : ""}` : "(left the page)")),
        });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(`${BASE}${path}`, { waitUntil: "load" });
  await page.waitForTimeout(SETTLE_MS);
  const shifts = await page.evaluate(() => window.__shifts);
  await ctx.close();
  return { total: shifts.reduce((sum, s) => sum + s.value, 0), shifts };
}

const browser = await launch();
try {
  await setLatency(LATENCY_MS);

  // The switch must really delay the page, otherwise this whole journey proves nothing.
  {
    const ctx = await browser.newContext({ viewport: SCREENS[0].viewport });
    const page = await ctx.newPage();
    const started = Date.now();
    await page.goto(`${BASE}/companies`, { waitUntil: "commit" });
    await page.getByRole("heading", { name: "Companies hiring beginners" }).waitFor({ timeout: 15000 });
    const headingAt = Date.now() - started;
    await page.locator("article").first().waitFor({ timeout: 15000 });
    const cardsAt = Date.now() - started;
    t.check("setup: with slow data the company cards arrive clearly after the page frame", cardsAt - headingAt >= LATENCY_MS * 0.5, `frame at ${headingAt} ms, cards at ${cardsAt} ms`);
    await ctx.close();
  }

  for (const screen of SCREENS) {
    for (const path of PAGES) {
      const { total, shifts } = await measure(browser, screen, path);
      const detail = shifts.map((s) => `${s.value.toFixed(3)}@${s.at}ms [${s.nodes.join(", ")}]`).join(" | ");
      t.check(`[${screen.name}] ${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, "<id>")}: layout shift ${total.toFixed(4)} is within ${BUDGET}`, total <= BUDGET, detail);
    }
  }
} finally {
  await setLatency(0).catch(() => {});
  await browser.close();
}
process.exit(t.done() ? 0 : 1);
