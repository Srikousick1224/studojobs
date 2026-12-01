// LOCAL DEV/TEST ONLY (stand-in = my imitation of Supabase, not the real one).
// KEYBOARD-ONLY pass, automated. The mouse is never used: everything is done with Tab, Shift+Tab, Enter, Space, Esc and the arrow keys.
// What it can prove: every page can be traversed without a trap, every stop has a name and a visible focus ring, focus is never hidden
// under the sticky header, a "skip to content" link exists, the header is in visual order, the command palette and the phone menu
// work and give focus back, forms can be filled in and sent, and errors are tied to their fields.
// What it CANNOT prove: whether the order and wording make sense to a person, or how a screen reader announces anything. That human
// pass (keyboard + NVDA/VoiceOver) is the checklist in docs/ACCESSIBILITY_CHECKLIST.md and stays a founder/tester task.
import pg from "pg";
import { BASE, context, launch, tracker, watch } from "./helpers.mjs";

const t = tracker();
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/studojob_local" });
await db.connect();
const one = async (sql) => (await db.query(sql)).rows[0];
const job = (await one("select id from jobs where status='published' order by created_at limit 1")).id;
await db.end();

// ---- what the page tells us about the element that has focus right now (runs inside the browser) -----------------------------------------
const STOP_INFO = () => {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return { isBody: true };
  window.__fk ??= new WeakMap(); window.__fkn ??= 0;
  if (!window.__fk.has(el)) window.__fk.set(el, ++window.__fkn);
  const r = el.getBoundingClientRect();
  const labelledBy = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
  const labels = el.labels ? [...el.labels].map((l) => l.textContent).join(" ") : "";
  const img = el.querySelector?.("img[alt]")?.getAttribute("alt") ?? "";
  const name = (el.getAttribute("aria-label") || labelledBy || labels || el.innerText || img || el.getAttribute("title") || el.getAttribute("placeholder") || el.value || "").replace(/\s+/g, " ").trim();
  const ringOn = (node) => {
    const cs = getComputedStyle(node);
    const outline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2 && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.outlineColor);
    let ring = false;
    for (const m of cs.boxShadow.matchAll(/(rgba?\([^)]*\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+(-?[\d.]+)px/g)) {
      const alpha = m[1].match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)/)?.[1];
      if ((alpha === undefined || parseFloat(alpha) > 0) && (parseFloat(m[4]) >= 2 || parseFloat(m[5]) >= 2)) ring = true;
    }
    return outline || ring;
  };
  const visuallyHidden = r.width <= 2 || r.height <= 2; // a custom-styled control: the visible card around it must show the ring
  const indicator = ringOn(el) || (visuallyHidden && !!(el.closest("label") && ringOn(el.closest("label"))));
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
  const hit = !visuallyHidden && cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight ? document.elementFromPoint(cx, cy) : null;
  const obscured = !!hit && !(el.contains(hit) || hit.contains(el));
  return {
    key: window.__fk.get(el), tag: el.tagName.toLowerCase(), name, hasName: name.length > 0, indicator, obscured, visuallyHidden,
    obscuredBy: obscured ? `${hit.tagName.toLowerCase()}.${String(hit.className).slice(0, 40)}` : "",
    x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight,
    inMain: !!el.closest("main"), inHeader: !!el.closest("header"), inDialog: !!el.closest("dialog"),
    isRadio: el.type === "radio", inputType: el.type ?? "",
  };
};
const press = (page, key) => page.keyboard.press(key);
const stop = (page) => page.evaluate(STOP_INFO);

/** Presses Tab from the top of the page until focus leaves the page or comes round again. */
async function tabThrough(page, max = 90) {
  await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
  const stops = []; let ended = false;
  for (let i = 0; i < max; i++) {
    await press(page, "Tab");
    const s = await stop(page);
    if (s.isBody) { ended = stops.length > 0; break; }
    if (stops.some((p) => p.key === s.key)) { ended = true; break; }
    stops.push(s);
  }
  return { stops, ended };
}
const tabUntil = async (page, test, max = 40) => { for (let i = 0; i < max; i++) { await press(page, "Tab"); const s = await stop(page); if (!s.isBody && test(s)) return s; } return null; };
const show = (xs) => xs.slice(0, 4).map((s) => `"${s.name || s.tag}"${s.obscuredBy ? ` under ${s.obscuredBy}` : ""}`).join(", ") + (xs.length > 4 ? ` (+${xs.length - 4} more)` : "");

/** Same walk backwards (Shift+Tab from the end of the page). Scrolling backwards parks the focused element at the TOP edge, where a sticky header can hide it. */
async function shiftTabThrough(page, max = 90) {
  await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, document.documentElement.scrollHeight); });
  const stops = []; let ended = false;
  for (let i = 0; i < max; i++) {
    await press(page, "Shift+Tab");
    const s = await stop(page);
    if (s.isBody) { ended = stops.length > 0; break; }
    if (stops.some((p) => p.key === s.key)) { ended = true; break; }
    stops.push(s);
  }
  return { stops, ended };
}

async function checkPage(browser, label, path, { who = null, viewport, minStops = 3, skipLink = null, minimalChrome = false } = {}) {
  // reducedMotion: smooth scrolling would still be moving when the positions are read; the resting place is the same either way.
  const ctx = await context(browser, who, { reducedMotion: "reduce", ...(viewport ? { viewport } : {}) });
  const page = await ctx.newPage();
  const errs = watch(page);
  await page.goto(`${BASE}${path}`);
  await page.locator("main, h1").first().waitFor({ timeout: 20000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  const positive = await page.evaluate(() => [...document.querySelectorAll("[tabindex]")].filter((e) => Number(e.getAttribute("tabindex")) > 0).length);
  const { stops, ended } = await tabThrough(page);
  t.check(`${label}: Tab visits ${stops.length} stops (at least ${minStops}) and then leaves or comes round: no keyboard trap`, stops.length >= minStops && ended, `${stops.length} stops, ended=${ended}`);
  t.check(`${label}: no element uses a positive tabindex (it would break the natural order)`, positive === 0, String(positive));
  const noName = stops.filter((s) => !s.hasName);
  t.check(`${label}: every stop has an accessible name`, noName.length === 0, show(noName));
  const noRing = stops.filter((s) => !s.indicator);
  t.check(`${label}: every stop shows a visible focus indicator`, noRing.length === 0, show(noRing));
  const zero = stops.filter((s) => !s.visuallyHidden && (s.w < 2 || s.h < 2));
  t.check(`${label}: nothing invisible takes focus`, zero.length === 0, show(zero));
  const under = stops.filter((s) => s.obscured);
  t.check(`${label}: focus is never hidden underneath another element such as the sticky header`, under.length === 0, show(under));
  const back = await shiftTabThrough(page);
  t.check(`${label}: Shift+Tab walks the same page backwards without a trap (${back.stops.length} stops)`, back.ended && Math.abs(back.stops.length - stops.length) <= 2, `${back.stops.length} backwards vs ${stops.length} forwards, ended=${back.ended}`);
  const backUnder = back.stops.filter((s) => s.obscured);
  t.check(`${label}: going backwards, focus is never hidden underneath the sticky header either`, backUnder.length === 0, show(backUnder));
  const backNoRing = back.stops.filter((s) => !s.indicator);
  t.check(`${label}: going backwards, every stop still shows its focus indicator`, backNoRing.length === 0, show(backNoRing));
  if (minimalChrome) {
    // Sign-in pages have no navigation to skip: the form must be within the first two stops (logo, then the form), and sit in a main landmark.
    const firstMain = stops.findIndex((s) => s.inMain);
    t.check(`${label}: the form is reached within two Tab presses (nothing to skip)`, firstMain >= 0 && firstMain <= 2, `first stop inside <main> is number ${firstMain + 1}`);
    t.check(`${label}: the page has exactly one <main> landmark`, (await page.locator("main").count()) === 1);
  }
  if (skipLink) {
    const first = stops[0];
    t.check(`${label}: the FIRST stop is the "${skipLink}" link`, first?.name === skipLink, `first stop is "${first?.name}"`);
    t.check(`${label}: the skip link is on screen when it has focus`, !!first && first.w > 20 && first.h > 10 && first.x >= 0 && first.y >= 0 && first.x + first.w <= first.vw, JSON.stringify(first && { x: first.x, y: first.y, w: first.w, h: first.h }));
    await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
    await press(page, "Tab"); await press(page, "Enter"); await press(page, "Tab");
    const after = await stop(page);
    const mainStops = await page.evaluate(() => document.querySelectorAll("main a[href], main button, main input, main select, main textarea, main [tabindex]:not([tabindex='-1'])").length);
    // A page whose main area has nothing to press (some admin overviews are read-only) correctly sends focus past the end.
    t.check(`${label}: Enter on the skip link then Tab lands inside the main content, past the navigation`, after.isBody ? mainStops === 0 : after.inMain, `landed on "${after.name}" (inMain=${after.inMain}, inHeader=${after.inHeader}); ${mainStops} focusable things inside main`);
  }
  t.check(`${label}: no console errors while tabbing`, errs.length === 0, errs.join(" | "));
  await ctx.close();
  return stops;
}

const browser = await launch();
try {
  // ============================================================================================================================
  // 1. Every important page, with the keyboard only
  // ============================================================================================================================
  console.log("\n# 1. Tab through pages");
  const SKIP_PUBLIC = "Skip to content";
  const SKIP_DASH = "Skip to content"; // the same words on every page, so people learn it once
  await checkPage(browser, "home", "/", { skipLink: SKIP_PUBLIC, minStops: 10 });
  await checkPage(browser, "jobs list", "/jobs", { skipLink: SKIP_PUBLIC, minStops: 10 });
  await checkPage(browser, "job page", `/jobs/${job}`, { skipLink: SKIP_PUBLIC, minStops: 10 });
  await checkPage(browser, "login", "/login", { minimalChrome: true, minStops: 8 });
  await checkPage(browser, "register", "/register", { minimalChrome: true, minStops: 10 });
  await checkPage(browser, "home on a phone", "/", { viewport: { width: 390, height: 844 }, skipLink: SKIP_PUBLIC, minStops: 5 });
  await checkPage(browser, "student dashboard", "/student", { who: "student@test.local", skipLink: SKIP_DASH, minStops: 8 });
  await checkPage(browser, "student profile form", "/student/profile", { who: "student@test.local", skipLink: SKIP_DASH, minStops: 15 });
  await checkPage(browser, "employer dashboard", "/employer", { who: "employer@test.local", skipLink: SKIP_DASH, minStops: 8 });
  await checkPage(browser, "admin dashboard", "/admin", { who: "admin@test.local", skipLink: SKIP_DASH, minStops: 6 });
  await checkPage(browser, "admin audit log", "/admin/audit", { who: "admin@test.local", skipLink: SKIP_DASH, minStops: 6 });
  await checkPage(browser, "student dashboard on a phone", "/student", { who: "student@test.local", viewport: { width: 390, height: 844 }, skipLink: SKIP_DASH, minStops: 5 });

  // ============================================================================================================================
  // 2. The header is in visual order (left to right)
  // ============================================================================================================================
  console.log("\n# 2. Header order");
  {
    const ctx = await context(browser, null);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/`); await page.locator("main").waitFor({ timeout: 20000 });
    const { stops } = await tabThrough(page);
    const header = stops.filter((s) => s.inHeader);
    const names = header.map((s) => s.name.replace(/\s+/g, " "));
    t.check("header: the stops are Logo, Jobs, Internships, Companies, Community, Career resources, then the tools and sign-in", ["Jobs", "Internships", "Companies", "Community", "Career resources"].every((n, i) => names[i + 1] === n), names.join(" > "));
    const xs = header.map((s) => s.x);
    t.check("header: focus moves strictly left to right along the bar (focus order = visual order)", xs.every((x, i) => i === 0 || x > xs[i - 1] - 1), xs.map(Math.round).join(","));
    t.check("header: the header comes before the page content in the Tab order", stops.findIndex((s) => s.inMain) > stops.map((s) => s.inHeader).lastIndexOf(true));
    await ctx.close();
  }

  // ============================================================================================================================
  // 3. Command palette (a modal dialog) with the keyboard
  // ============================================================================================================================
  console.log("\n# 3. Command palette");
  {
    const ctx = await context(browser, null);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/`); await page.locator("main").waitFor({ timeout: 20000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    const btn = await tabUntil(page, (s) => /^Search/.test(s.name));
    t.check("palette: the header 'Search' button is reachable with Tab", !!btn);
    await press(page, "Enter");
    const isOpen = () => page.evaluate(() => document.querySelector('dialog[aria-label="Command palette"]')?.open === true);
    await page.waitForFunction(() => document.querySelector('dialog[aria-label="Command palette"]')?.open === true, null, { timeout: 5000 }).catch(() => {});
    t.check("palette: Enter on the button opens it", await isOpen());
    const inField = await stop(page);
    t.check("palette: focus moves into the search box (a screen reader hears 'Search pages and settings')", inField.name === "Search pages and settings" && inField.inDialog, inField.name);
    await page.keyboard.type("job");
    const options = await page.locator('[role="option"]').count();
    t.check("palette: typing filters the list (options appear)", options >= 1, String(options));
    const first = await page.evaluate(() => document.querySelector('[role="combobox"]')?.getAttribute("aria-activedescendant"));
    await press(page, "ArrowDown");
    const second = await page.evaluate(() => document.querySelector('[role="combobox"]')?.getAttribute("aria-activedescendant"));
    t.check("palette: the arrow keys move the highlighted option (aria-activedescendant changes)", !!first && !!second && (options < 2 || first !== second), `${first} -> ${second}`);
    t.check("palette: exactly one option is marked selected", (await page.locator('[role="option"][aria-selected="true"]').count()) === 1);
    for (let i = 0; i < 6; i++) await press(page, "Tab");
    const trapped = await stop(page);
    t.check("palette: it is modal: after six Tab presses focus is still inside the dialog", trapped.inDialog === true, `"${trapped.name}" inDialog=${trapped.inDialog}`);
    await press(page, "Escape");
    t.check("palette: Esc closes it", !(await isOpen()));
    const back = await stop(page);
    t.check("palette: focus returns to the 'Search' button that opened it", /^Search/.test(back.name), `focus is on "${back.name || (back.isBody ? "nothing (body)" : back.tag)}"`);
    await press(page, "Control+k");
    await page.waitForFunction(() => document.querySelector('dialog[aria-label="Command palette"]')?.open === true, null, { timeout: 5000 }).catch(() => {});
    t.check("palette: Ctrl+K opens it from anywhere", await isOpen());
    await page.keyboard.type("Jobs");
    await press(page, "Enter");
    await page.waitForURL((u) => u.pathname === "/jobs", { timeout: 15000 }).catch(() => {});
    t.check("palette: Enter on a result goes to that page and closes the dialog", new URL(page.url()).pathname === "/jobs" && !(await isOpen()), page.url());
    await ctx.close();
  }

  // ============================================================================================================================
  // 4. The phone menu
  // ============================================================================================================================
  console.log("\n# 4. Phone menu");
  {
    const ctx = await context(browser, null, { viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/`); await page.locator("main").waitFor({ timeout: 20000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    const toggle = await tabUntil(page, (s) => s.name === "Open menu");
    t.check("phone menu: the 'Open menu' button is reachable with Tab", !!toggle);
    await press(page, "Enter");
    const expanded = () => page.evaluate(() => document.querySelector('[aria-controls="mobile-menu"]')?.getAttribute("aria-expanded"));
    t.check("phone menu: Enter opens it (aria-expanded=true) and the button is renamed 'Close menu'", (await expanded()) === "true" && (await stop(page)).name === "Close menu");
    t.check("phone menu: focus stays on the button (it is not lost)", (await stop(page)).name === "Close menu");
    await press(page, "Tab");
    const firstLink = await stop(page);
    t.check("phone menu: the next Tab goes into the menu's first link", firstLink.name === "Jobs", firstLink.name);
    const menuLinks = await page.locator("#mobile-menu a").count();
    t.check("phone menu: its links are all reachable (there are several)", menuLinks >= 5, String(menuLinks));
    await press(page, "Shift+Tab");
    await press(page, "Space");
    t.check("phone menu: Space on the button closes it again", (await expanded()) === "false" && (await page.locator("#mobile-menu").count()) === 0);
    await ctx.close();
  }

  // ============================================================================================================================
  // 5. Forms with the keyboard only
  // ============================================================================================================================
  console.log("\n# 5. Forms");
  {
    // log in
    const ctx = await context(browser, null);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/login`); await page.locator("h1").first().waitFor({ timeout: 20000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    const email = await tabUntil(page, (s) => s.name === "Email");
    t.check("login: the Email field is reachable with Tab", !!email);
    await page.keyboard.type("student@test.local");
    await press(page, "Tab");
    const pw = await stop(page);
    t.check("login: Tab from Email goes straight to Password", pw.name === "Password", pw.name);
    await page.keyboard.type("Password123!");
    await press(page, "Tab");
    const eye = await stop(page);
    t.check("login: the next Tab reaches the 'show password' button", /show password/i.test(eye.name), eye.name);
    await press(page, "Space");
    const typeNow = await page.evaluate(() => document.querySelector('input[autocomplete="current-password"], #password')?.type);
    t.check("login: Space on that button reveals the password and keeps focus on the button", typeNow === "text" && /hide password/i.test((await stop(page)).name), `${typeNow} / ${(await stop(page)).name}`);
    await press(page, "Space");
    t.check("login: Space again hides it", (await page.evaluate(() => document.querySelector('input[autocomplete="current-password"], #password')?.type)) === "password");
    await press(page, "Shift+Tab");
    await press(page, "Enter"); // Enter inside the password field sends the form
    await page.waitForURL(/\/student/, { timeout: 20000 }).catch(() => {});
    t.check("login: Enter in the Password field sends the form and opens the student dashboard", new URL(page.url()).pathname === "/student", page.url());

    // log out with the keyboard
    await page.getByRole("button", { name: "Log out" }).first().waitFor({ timeout: 20000 }); // (two <main>s coexist for a moment while the page changes, so do not wait on "main")
    const logout = await tabUntil(page, (s) => s.name === "Log out", 60);
    t.check("dashboard: the 'Log out' button is reachable with Tab", !!logout);
    await press(page, "Enter");
    await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 }).catch(() => {});
    await page.goto(`${BASE}/student`); await page.waitForLoadState("networkidle").catch(() => {});
    t.check("dashboard: Enter on 'Log out' really signs out (the student area now asks for a login)", /\/login/.test(page.url()), page.url());
    await ctx.close();
  }
  {
    // register: account-type radios and error wiring
    const ctx = await context(browser, null);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/register`); await page.getByLabel("Full name").waitFor({ timeout: 20000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    const radio = await tabUntil(page, (s) => s.isRadio);
    t.check("register: Tab reaches the account-type choice with the current choice (Student) selected", !!radio && (await page.locator('input[name="accountType"][value="student"]').isChecked()));
    await press(page, "ArrowRight");
    t.check("register: the arrow key switches to Employer (a real radio group)", await page.locator('input[name="accountType"][value="employer"]').isChecked());
    t.check("register: choosing Employer changes the email label to 'Work email'", (await page.getByLabel("Work email").count()) === 1);
    await press(page, "ArrowLeft");
    t.check("register: the other arrow key goes back to Student", await page.locator('input[name="accountType"][value="student"]').isChecked());
    await page.getByLabel("Full name").focus();
    await press(page, "Enter"); // send the empty form with the keyboard
    await page.getByText("Enter your full name.").waitFor({ timeout: 8000 }).catch(() => {});
    const wiring = await page.evaluate(() => [...document.querySelectorAll('input[aria-invalid="true"]')].map((i) => {
      const d = document.getElementById(i.getAttribute("aria-describedby") ?? "");
      return { id: i.id, text: d?.textContent ?? "", alert: d?.getAttribute("role") === "alert" };
    }));
    t.check("register: an empty form marks the name, email and password fields aria-invalid (the two empty passwords do match)", wiring.map((w) => w.id).sort().join() === "email,fullName,password", JSON.stringify(wiring.map((w) => w.id)));
    t.check("register: each invalid field points (aria-describedby) at its own error text", wiring.every((w) => w.text.length > 5), JSON.stringify(wiring));
    t.check("register: each error message is announced to screen readers (role=alert)", wiring.every((w) => w.alert));
    t.check("register: focus is still on a form control (not lost) after the failed send", !(await stop(page)).isBody);
    await ctx.close();
  }
} finally {
  await browser.close();
}
process.exit(t.done() ? 0 : 1);
