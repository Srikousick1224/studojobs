import assert from "node:assert/strict";
import { test } from "node:test";
import { safeNextPath } from "../src/lib/safe-redirect";

/**
 * The ?next= value after login must stay on our own site. The 2026-11-23 bug: "/<tab>/evil.com" passed the old check, and URL parsers
 * delete the tab, which leaves "//evil.com". These tests ask the same question a browser does (what host does this resolve to?),
 * so they also catch shapes nobody thought of.
 */
const FALLBACK = "/FALLBACK";
const SITE = "https://studojob.example";
const SITE_HOST = new URL(SITE).host;
const hostOf = (path: string) => new URL(path, SITE).host;

test("normal same-site paths pass through unchanged", () => {
  const fine = ["/", "/student", "/jobs?type=internship&q=a%20b", "/jobs/abc-123#apply", "/student/applications", "/%2F%2Fevil.com", "/%09/evil.com", "/@evil.com", "/..//evil.com", "/a b"];
  for (const ok of fine) assert.equal(safeNextPath(ok, FALLBACK), ok, ok);
});

test("addresses that lead to another site are refused", () => {
  const bad: (string | null | undefined)[] = ["//evil.com", "///evil.com", "/\\evil.com", "\\\\evil.com", "//\\evil.com", "https://evil.com", "http://evil.com/x", "javascript:alert(1)", "data:text/html,x", "mailto:a@b.c", " //evil.com", "\t//evil.com", "evil.com", "", null, undefined];
  for (const b of bad) assert.equal(safeNextPath(b, FALLBACK), FALLBACK, JSON.stringify(b));
  assert.equal(safeNextPath("//evil.com"), "/", "the default fallback is the home page");
});

test("tabs and line breaks cannot hide a second slash (the 2026-11-23 bug)", () => {
  for (const c of ["\t", "\n", "\r", "\t\t", "\t\n", "\n\r", "\r\n\t"]) {
    assert.equal(safeNextPath(`/${c}/evil.com`, FALLBACK), FALLBACK, JSON.stringify(c));
    assert.equal(safeNextPath(`/${c}\\evil.com`, FALLBACK), FALLBACK, JSON.stringify(c));
  }
});

test("no control character is accepted anywhere in the value", () => {
  for (let code = 0; code < 0x20; code++) {
    const c = String.fromCharCode(code);
    assert.equal(safeNextPath(`/${c}/evil.com`, FALLBACK), FALLBACK, `control character ${code} after the first slash`);
    assert.equal(safeNextPath(`/ok${c}`, FALLBACK), FALLBACK, `control character ${code} at the end`);
  }
  assert.equal(safeNextPath("/\u007f/evil.com", FALLBACK), FALLBACK, "DEL");
  assert.equal(safeNextPath("/ok\u007f", FALLBACK), FALLBACK, "DEL at the end");
});

test("whatever comes back always resolves to our own site (every combination of 21 hostile-looking pieces, 4 deep)", () => {
  const pieces = ["/", "//", "\\", "\t", "\n", "\r", "%09", "%0a", "%2f", ".", "..", "@", ":", "evil.com", "a", "?", "#", " ", " ", " ", "／"];
  let tried = 0;
  let accepted = 0;
  const walk = (prefix: string, depth: number) => {
    if (depth === 0) {
      tried++;
      const out = safeNextPath(prefix, FALLBACK);
      if (out !== FALLBACK) {
        accepted++;
        assert.equal(hostOf(out), SITE_HOST, `${JSON.stringify(prefix)} was accepted but a browser would leave the site`);
      }
      return;
    }
    for (const p of pieces) walk(prefix + p, depth - 1);
  };
  walk("/", 4);
  assert.equal(tried, 21 ** 4);
  assert.ok(accepted > 1000, `the test must also see many accepted values, or it proves nothing (accepted ${accepted})`);
});
