import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * Guard against layout shift (a page that jumps while it loads), the cause of a failed performance gate on 2026-11-22.
 *
 * Two rules, both about the "loading" placeholder a page shows before its live data arrives:
 *  1. The public layout's header placeholder must have the header's exact height. With `fallback={null}` the header popped in
 *     after the first paint and pushed the whole page down by 65px.
 *  2. A page-level placeholder must not be a short fixed box (h-72, h-96). The footer is visible under a short box and gets pushed
 *     down when the real list arrives. Use `min-h-[80vh]` for long lists, or the measured height of the content for a short page.
 *
 * Why a source test next to the browser journey (scripts/dev/e2e/layout-shift.mjs): the journey measures the real shift, but it
 * cannot force the header to arrive late, so only this test protects rule 1. Rules are checked against examples first, so the
 * guard cannot silently go quiet.
 */
const TAILWIND_PX_PER_UNIT = 4;
const HEADER_BORDER_PX = 1;

/** Height in px of the header's inner bar plus its bottom border, read from the header component's source. */
export function headerHeightPx(headerSource: string): number | null {
  const bar = /<header[^>]*\bborder-b\b[^>]*>\s*<div className="[^"]*\bh-(\d+)\b/.exec(headerSource);
  return bar ? Number(bar[1]) * TAILWIND_PX_PER_UNIT + HEADER_BORDER_PX : null;
}

/** Height in px of the placeholder used while the header streams in, read from the layout's source (null = none or not fixed). */
export function headerPlaceholderPx(layoutSource: string): number | null {
  const m = /<Suspense fallback=\{(<div[^}]*?\bh-\[(\d+)px\][^}]*?\/>)\}>\s*<(?:SiteHeader|LocalizedHeader)\b/.exec(layoutSource); // LocalizedHeader only adds the language
  return m ? Number(m[2]) : null;
}

/** Page-level placeholders that are short fixed boxes, which is what pushes a visible footer down. */
export function shortFixedPlaceholders(pageSource: string): string[] {
  return [...pageSource.matchAll(/<Suspense fallback=\{<div className="([^"]*)"/g)]
    .map((m) => m[1])
    .filter((classes) => {
      const h = /(?:^|\s)h-(\d+)(?:\s|$)/.exec(classes);
      return h !== null && Number(h[1]) <= 96; // h-96 = 24rem = 384px
    });
}

test("rule helpers flag what they should and allow what they should", () => {
  const header = `<header className="header-scroll sticky top-0 z-40 border-b border-ink-100"><div className="mx-auto flex h-16 max-w-7xl items-center">`;
  assert.equal(headerHeightPx(header), 65);
  assert.equal(headerHeightPx(`<header className="x"><div className="h-16">`), null, "no border-b: not the header we mean");
  const good = `<Suspense fallback={<div aria-hidden="true" className="sticky top-0 h-[65px] border-b" />}>\n <SiteHeader a="b"`;
  assert.equal(headerPlaceholderPx(good), 65);
  assert.equal(headerPlaceholderPx(`<Suspense fallback={null}>\n <SiteHeader`), null, "fallback={null} is exactly the bug");
  assert.equal(headerPlaceholderPx(`<Suspense fallback={<div className="h-10" />}>\n <SiteHeader`), null, "a placeholder with no exact pixel height does not count");
  assert.deepEqual(shortFixedPlaceholders(`<Suspense fallback={<div className="h-72 animate-pulse" />}>`), ["h-72 animate-pulse"]);
  assert.deepEqual(shortFixedPlaceholders(`<Suspense fallback={<div className="h-96 rounded" />}>`), ["h-96 rounded"]);
  assert.deepEqual(shortFixedPlaceholders(`<Suspense fallback={<div className="min-h-[80vh] animate-pulse" />}>`), []);
  assert.deepEqual(shortFixedPlaceholders(`<Suspense fallback={<div className="h-[42rem] animate-pulse" />}>`), []);
});

// ---- the real files ---------------------------------------------------------------------------------------------------------------
const ROOT = path.resolve(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("the public layout reserves the header's exact height while the header streams in", () => {
  const expected = headerHeightPx(read("src/components/layout/SiteHeader.tsx"));
  assert.ok(expected, "could not read the header height from SiteHeader.tsx (did its markup change? update this test)");
  const actual = headerPlaceholderPx(read("src/app/(site)/layout.tsx"));
  assert.ok(actual, "src/app/(site)/layout.tsx must wrap <SiteHeader> in <Suspense fallback={<div ... h-[NNpx] .../>}>, not fallback={null}");
  assert.equal(actual, expected, `the placeholder is ${actual}px but the header is ${expected}px: the page will jump by ${Math.abs(expected - actual)}px`);
});

function pages(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) pages(full, out);
    else if (entry.name === "page.tsx") out.push(full);
  }
  return out;
}

test("no public page waits for its data behind a short fixed placeholder", () => {
  const home = path.join(ROOT, "src", "app", "(site)", "page.tsx"); // the home page is long: its placeholders sit far below the fold
  const offenders: string[] = [];
  for (const file of pages(path.join(ROOT, "src", "app", "(site)"))) {
    if (file === home) continue;
    for (const classes of shortFixedPlaceholders(fs.readFileSync(file, "utf8"))) offenders.push(`${path.relative(ROOT, file)}: "${classes}"`);
  }
  assert.deepEqual(offenders, [], "use min-h-[80vh] (long lists) or the content's measured height (short pages) instead of a short fixed box");
});
