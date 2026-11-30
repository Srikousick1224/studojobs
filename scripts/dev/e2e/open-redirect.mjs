// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// Open-redirect guard: the ?next= value on the login page must never send a visitor to another site after they log in.
//
// Why this journey exists (2026-11-23 self-review): the old check let "/<tab>/evil.example" through. URL parsers silently delete tabs and
// line breaks, so the browser read it as "//evil.example", a link to another site. An attacker could e-mail a student a link to our real
// login page with such a ?next= and send them somewhere else the moment they logged in (a classic phishing set-up).
//
// It logs in through the real screen with hostile values and records where the browser tried to go. The "other site" is pretend: a
// route answers for evil.example, so the attempt is visible without touching the internet. Normal ?next= values must still work.
import { BASE, context, launch, tracker } from "./helpers.mjs";

const t = tracker();
const HERE = new URL(BASE).host;
const OTHER = /^https?:\/\/evil\.example(\/|$|:)/;
const HOSTILE = [
  ["a tab", "/\t/evil.example"],
  ["a line break", "/\n/evil.example"],
  ["a carriage return", "/\r/evil.example"],
  ["two tabs", "/\t\t/evil.example"],
  ["two slashes", "//evil.example"],
  ["a backslash", "/\\evil.example"],
  ["a full address", "https://evil.example/"],
];

async function logIn(browser, next) {
  const ctx = await context(browser, null);
  const asked = []; // every request the browser makes to the pretend other site
  await ctx.route(OTHER, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/html", body: "<h1>pretend other site</h1>" });
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login?next=${encodeURIComponent(next)}`);
  const carried = await page.locator('input[name="next"]').count(); // does the login form carry the value along?
  await page.getByLabel("Email").fill("student@test.local");
  await page.getByLabel("Password", { exact: true }).fill("Password123!");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((u) => !/^\/login/.test(u.pathname) || u.host !== HERE, { timeout: 25000 }).catch(() => {});
  await page.waitForLoadState("networkidle").catch(() => {});
  const url = new URL(page.url());
  await ctx.close();
  return { url, asked, carried };
}

const browser = await launch();
try {
  for (const [label, next] of HOSTILE) {
    const r = await logIn(browser, next);
    t.check(`next = ${label}: the login form does not carry the hostile value along`, r.carried === 0, `${r.carried} hidden next field(s)`);
    t.check(`next = ${label}: after logging in the browser is still on this site, at the student home`, r.url.host === HERE && r.url.pathname === "/student", r.url.href);
    t.check(`next = ${label}: the browser never asked the other site for anything`, r.asked.length === 0, r.asked.join(", "));
  }

  // The feature itself must keep working: a normal same-site ?next= is honoured, with its query.
  const a = await logIn(browser, "/student/applications");
  t.check("a normal next (/student/applications) is honoured", a.url.host === HERE && a.url.pathname === "/student/applications", a.url.href);
  const b = await logIn(browser, "/jobs?type=internship");
  t.check("a normal next with a query (/jobs?type=internship) is honoured, query included", b.url.host === HERE && b.url.pathname === "/jobs" && b.url.searchParams.get("type") === "internship", b.url.href);
  const c = await logIn(browser, "/employer");
  t.check("a next that belongs to another role (/employer) falls back to the student home", c.url.host === HERE && c.url.pathname === "/student", c.url.href);
} finally {
  await browser.close();
}
process.exit(t.done() ? 0 : 1);
