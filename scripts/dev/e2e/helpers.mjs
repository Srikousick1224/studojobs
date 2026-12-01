// LOCAL DEV/TEST ONLY: shared helpers for browser checks against the local stand-in.
import fs from "node:fs";
import { createRequire } from "node:module";
import { mint, cookieValue } from "../mint-session.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

export const BASE = process.env.APP_URL ?? "http://localhost:3060";
export const COOKIE_NAME = "sb-localhost-auth-token";

/** PW_CHANNEL=msedge (or chrome) uses a browser already installed on the PC instead of downloading Playwright's own. */
export async function launch() { return chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}); }

/** New isolated browser context, optionally signed in as a local test user. */
export async function context(browser, email, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  if (email) {
    const value = cookieValue(await mint(email));
    await ctx.addCookies([{ name: COOKIE_NAME, value, url: BASE }]);
  }
  return ctx;
}

export function tracker() {
  let passed = 0, failed = 0;
  const failures = [];
  return {
    check(name, ok, detail = "") { if (ok) passed++; else { failed++; failures.push(name); } console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  -> " + detail : ""}`); },
    done() { console.log(`\n${passed} passed, ${failed} failed`); if (failed) console.log("FAILED:", failures.join(" | ")); return failed === 0; },
  };
}

/** Collects console errors and failed requests from a page so tests can assert there are none. */
export function watch(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource.*(401|404)/.test(m.text())) errors.push("console: " + m.text()); });
  return errors;
}

const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/** Runs axe-core (WCAG 2.0/2.1 A + AA) on the page as it is now. Returns every violation; the caller decides which impacts fail. */
export async function axeViolations(page) {
  await page.waitForFunction(() => document.title.trim().length > 0, null, { timeout: 15000 }).catch(() => {}); // Next streams <title>
  await page.waitForTimeout(1600); // let reveal animations settle so contrast is measured on final colours
  await page.addScriptTag({ content: axeSource });
  const res = await page.evaluate(async (tags) => await window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] }), AXE_TAGS);
  return res.violations;
}
export const seriousOnly = (violations) => violations.filter((v) => v.impact === "serious" || v.impact === "critical");
export const describeViolations = (vs) => vs.map((v) => `${v.id}(${v.impact}) x${v.nodes.length}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" ; ")}`).join(" | ");
