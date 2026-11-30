// LOCAL DEV/TEST ONLY: the installable app in a real browser (Edge/Chromium) against the production build on localhost.
// Proves: the service worker registers and takes control; with the network cut, opening a page shows the stored
// "You are offline" page; personal pages are never stored in the cache; build files are cached.
import { execSync } from "node:child_process";
import { BASE, context, launch, tracker } from "./helpers.mjs";

const t = tracker();
const browser = await launch();
try {
  const ctx = await context(browser, "student@test.local");
  const page = await ctx.newPage();
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  const state = await page.evaluate(async () => {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 15000))]);
    return { registered: !!reg, scope: reg?.scope ?? null, script: reg?.active?.scriptURL ?? null };
  });
  t.check("the service worker registers for the whole site", state.registered && state.scope === BASE + "/" && state.script === BASE + "/sw.js", JSON.stringify(state));
  await page.reload({ waitUntil: "networkidle" });
  t.check("after a reload the page is controlled by the worker", await page.evaluate(() => !!navigator.serviceWorker.controller));
  await page.goto(BASE + "/student", { waitUntil: "networkidle" });
  const cached = await page.evaluate(async () => {
    const out = [];
    for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(new URL(req.url).pathname);
    return out;
  });
  t.check("the offline page and icons are stored", cached.includes("/offline.html") && cached.some((p) => p.startsWith("/icons/")), cached.slice(0, 5).join(","));
  t.check("build files are cached", cached.some((p) => p.startsWith("/_next/static/")));
  t.check("no personal page is ever stored (dashboard, profile, API)", !cached.some((p) => /^\/(student|employer|admin|api)\b/.test(p)), cached.filter((p) => /^\/(student|employer|admin|api)/.test(p)).join(","));
  const manifestLink0 = await page.evaluate(() => document.querySelector('link[rel="manifest"]')?.getAttribute("href"));
  t.check("pages link the manifest (installable)", manifestLink0 === "/manifest.webmanifest");
  // "No internet": Playwright's setOffline does not reach the service worker's own requests in Chromium, so with
  // PWA_STOP_SERVER=1 the journey makes the app really unreachable by stopping the local server (run it LAST).
  if (process.env.PWA_STOP_SERVER === "1") {
    const port = new URL(BASE).port || "80";
    execSync(process.platform === "win32"
      ? `powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${port} -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }"`
      : `fuser -k ${port}/tcp || true`);
    await new Promise((r) => setTimeout(r, 1500));
    await page.goto(BASE + "/jobs").catch(() => {});
    await page.waitForTimeout(3000); // the old offline page crashed into "Something went wrong" after about a second
    t.check("server unreachable: opening a page shows the stored 'You are offline' page, and it stays", (await page.getByRole("heading", { name: "You are offline" }).count()) === 1 && (await page.getByText("Something went wrong").count()) === 0);
    t.check("the offline page shows no personal data", !(await page.locator("body").innerText()).includes("Asha"));
  } else {
    console.log("  (offline check skipped: run with PWA_STOP_SERVER=1 as the last journey)");
  }
} catch (err) {
  t.check("the journey ran to the end", false, err.stack?.split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
}
process.exit(t.done() ? 0 : 1);
