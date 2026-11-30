import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSearchArgs, cleanQuery, isMissingFunction, MAX_QUERY_LENGTH, orderByIds, parseHits } from "../src/lib/search/search-core";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

test("cleanQuery trims, cuts to 100 characters and treats blank as no search", () => {
  assert.equal(cleanQuery("  python  "), "python");
  assert.equal(cleanQuery(undefined), "");
  assert.equal(cleanQuery(null), "");
  assert.equal(cleanQuery("   \n\t "), "");
  assert.equal(cleanQuery("a".repeat(500)).length, MAX_QUERY_LENGTH);
  assert.equal(cleanQuery("a".repeat(99) + " " + "b".repeat(50)), "a".repeat(99), "a space left at the cut is trimmed away");
});

test("buildSearchArgs keeps only known values, everything else means 'no filter'", () => {
  const a = buildSearchArgs({ type: "internship", mode: "remote", level: "entry", paid: true, location: "  Chennai ", category: "7" }, "python", 1, 12);
  assert.deepEqual(a, { p_query: "python", p_type: "internship", p_mode: "remote", p_level: "entry", p_paid: true, p_location: "Chennai", p_category: 7, p_limit: 12, p_offset: 0 });
  const b = buildSearchArgs({ type: "hacker", mode: "moon", level: "god", paid: false, location: "   ", category: "abc" }, "x", 1, 12);
  assert.deepEqual([b.p_type, b.p_mode, b.p_level, b.p_paid, b.p_location, b.p_category], [null, null, null, null, null, null]);
  const c = buildSearchArgs({}, "x", 1, 12);
  assert.deepEqual([c.p_type, c.p_mode, c.p_level, c.p_paid, c.p_location, c.p_category], [null, null, null, null, null, null]);
});

test("buildSearchArgs passes on every value the database allows", () => {
  for (const v of ["job", "internship", "freelance"]) assert.equal(buildSearchArgs({ type: v }, "x", 1, 12).p_type, v);
  for (const v of ["remote", "hybrid", "onsite"]) assert.equal(buildSearchArgs({ mode: v }, "x", 1, 12).p_mode, v);
  for (const v of ["internship", "entry", "graduate", "junior"]) assert.equal(buildSearchArgs({ level: v }, "x", 1, 12).p_level, v);
});

test("buildSearchArgs: the category must be plain digits (no signs, decimals, exponents or huge numbers)", () => {
  for (const bad of ["-1", "1.5", "1e3", "0x10", "12abc", " 3", "", "1234567890123"]) assert.equal(buildSearchArgs({ category: bad }, "x", 1, 12).p_category, null, bad);
  assert.equal(buildSearchArgs({ category: "0" }, "x", 1, 12).p_category, 0);
  assert.equal(buildSearchArgs({ category: "123456789" }, "x", 1, 12).p_category, 123456789);
});

test("buildSearchArgs: location is cut to 100 characters; the person's % and _ are passed on untouched (the database escapes them)", () => {
  assert.equal(buildSearchArgs({ location: "c".repeat(300) }, "x", 1, 12).p_location?.length, 100);
  assert.equal(buildSearchArgs({ location: "100%_" }, "x", 1, 12).p_location, "100%_");
});

test("buildSearchArgs: paging maths", () => {
  assert.equal(buildSearchArgs({}, "x", 1, 12).p_offset, 0);
  assert.equal(buildSearchArgs({}, "x", 3, 12).p_offset, 24);
  assert.equal(buildSearchArgs({}, "x", 2.9, 12).p_offset, 12, "a fractional page is rounded down");
  for (const bad of [0, -4, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(buildSearchArgs({}, "x", bad, 12).p_offset, 0, String(bad));
  assert.equal(buildSearchArgs({}, "x", 5, 7).p_limit, 7);
});

test("isMissingFunction is true only for 'function not found' errors", () => {
  assert.equal(isMissingFunction({ code: "PGRST202", message: "Could not find the function" }), true);
  assert.equal(isMissingFunction({ code: "42883", message: "function extensions.levenshtein does not exist" }), true);
  for (const other of [{ code: "42501" }, { code: "PGRST301" }, { code: "57014" }, { code: "PGRST116" }, { code: null }, { message: "function search_jobs does not exist" }, {}]) {
    assert.equal(isMissingFunction(other), false, JSON.stringify(other));
  }
  assert.equal(isMissingFunction(null), false);
  assert.equal(isMissingFunction(undefined), false);
});

test("parseHits accepts the function's rows and rejects anything else", () => {
  const ok = parseHits([{ job_id: UUID_A, score: 0.5, total: 3, is_fuzzy: false }, { job_id: UUID_B, score: "0.25", total: "3", is_fuzzy: true }]);
  assert.equal(ok?.length, 2);
  assert.equal(ok?.[1].total, 3, "a number sent as text is still read as a number");
  assert.equal(ok?.[1].score, 0.25);
  assert.deepEqual(parseHits([]), []);
  for (const bad of [null, undefined, {}, "x", 5, [{ job_id: "nope", score: 1, total: 1, is_fuzzy: false }], [{ job_id: UUID_A, score: 1, total: 1 }], [{ job_id: UUID_A, score: 1, total: -1, is_fuzzy: false }], [{ job_id: UUID_A, score: 1, total: 1.5, is_fuzzy: false }]]) {
    assert.equal(parseHits(bad), null, JSON.stringify(bad));
  }
  assert.equal(parseHits([{ job_id: UUID_A, score: 1, total: 1, is_fuzzy: false }, { nope: true }]), null, "one bad row rejects the whole answer");
});

test("orderByIds follows the ranking, skips missing ids and ignores extra rows", () => {
  const rows = [{ id: "c", n: 3 }, { id: "a", n: 1 }, { id: "b", n: 2 }, { id: "z", n: 26 }];
  assert.deepEqual(orderByIds(["a", "b", "c"], rows).map((r) => r.id), ["a", "b", "c"]);
  assert.deepEqual(orderByIds(["c", "x", "a"], rows).map((r) => r.id), ["c", "a"], "an id with no row is skipped");
  assert.deepEqual(orderByIds(["a", "a", "b"], rows).map((r) => r.id), ["a", "b"], "a repeated id gives one row");
  assert.deepEqual(orderByIds([], rows), []);
  assert.deepEqual(orderByIds(["a"], []), []);
});

test("the app uses the ranked search only when there are words to search, and falls back when it is missing (source guard)", () => {
  const src = readFileSync(join(__dirname, "..", "src", "lib", "stage-e", "job-queries.ts"), "utf8");
  assert.match(src, /rpc\("search_jobs"/);
  assert.match(src, /isMissingFunction\(error\) \? null/, "a missing function returns null so the old search runs");
  assert.match(src, /if \(q\) \{\s*const ranked = await rankedSearch/, "no words = no ranked search (home page, sitemap and filters-only keep the old fast path)");
  assert.match(src, /textSearch\("search", q, \{ type: "websearch", config: "english" \}\)/, "the plain full-text search is still there as the fallback");
  assert.match(src, /\.eq\("status", "published"\)/);
  const core = readFileSync(join(__dirname, "..", "src", "lib", "search", "search-core.ts"), "utf8");
  assert.doesNotMatch(core, /supabase|server-only/i, "the helpers stay pure: no database or server-only imports");
});
