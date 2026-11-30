import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanName, describeFilters, isEmptySearch, jobsUrl, messageFor, newBadge, normalizeFilters, saveErrorCode } from "../src/lib/saved-searches/core";

test("normalizeFilters keeps only known filters with allowed values", () => {
  assert.deepEqual(normalizeFilters({ q: "  React   Native ", type: "internship", mode: "remote", level: "entry", location: " Bengaluru ", category: "7", paid: "1", evil: "x", name: "n" }),
    { q: "react native", type: "internship", mode: "remote", level: "entry", location: "Bengaluru", category: "7", paid: true });
  assert.deepEqual(normalizeFilters({ type: "boss", mode: "moon", level: "god", category: "-1", paid: "0", q: "   " }), {});
  assert.deepEqual(normalizeFilters({ category: "1e3" }), {});
  assert.deepEqual(normalizeFilters({ category: "0007" }), { category: "7" }, "same category, same stored value");
  assert.deepEqual(normalizeFilters({ q: ["first", "second"] }), { q: "first" }, "repeated parameter: the first one");
});

test("normalizeFilters cuts long text: search 100, location 100", () => {
  assert.equal(normalizeFilters({ q: "a".repeat(300) }).q!.length, 100);
  assert.equal(normalizeFilters({ location: "b".repeat(300) }).location!.length, 100);
});

test("the same search typed differently is stored the same way (so the 'no copies' rule works)", () => {
  assert.deepEqual(normalizeFilters({ q: "REACT", location: "Bengaluru" }), normalizeFilters({ location: "Bengaluru ", q: " react " }));
});

test("isEmptySearch", () => {
  assert.equal(isEmptySearch(normalizeFilters({})), true);
  assert.equal(isEmptySearch(normalizeFilters({ paid: "1" })), false);
});

test("describeFilters and jobsUrl", () => {
  const f = normalizeFilters({ q: "react", type: "internship", mode: "remote", location: "Bengaluru", paid: "1", category: "3" });
  assert.equal(describeFilters(f, "Engineering"), "“react” · Internships · Remote · Bengaluru · Engineering · Paid only");
  assert.equal(describeFilters({}), "All opportunities");
  assert.equal(jobsUrl(f), "/jobs?q=react&type=internship&mode=remote&location=Bengaluru&category=3&paid=1");
  assert.equal(jobsUrl({}), "/jobs");
  assert.equal(jobsUrl({ q: "c++ & go" }), "/jobs?q=c%2B%2B+%26+go", "special characters are encoded");
});

test("cleanName: trimmed, max 60, falls back to a description", () => {
  const f = normalizeFilters({ q: "react" });
  assert.equal(cleanName("  My   search ", f), "My search");
  assert.equal(cleanName("", f), "react");
  assert.equal(cleanName("x".repeat(99), f).length, 60);
  assert.equal(cleanName(null, {}), "All opportunities");
});

test("newBadge: nothing for 0, a number, then 50+", () => {
  assert.equal(newBadge(0), "");
  assert.equal(newBadge(-2), "");
  assert.equal(newBadge(3), "3 new");
  assert.equal(newBadge(49), "49 new");
  assert.equal(newBadge(50), "50+ new");
});

test("database errors become fixed message codes; unknown codes show nothing", () => {
  assert.equal(saveErrorCode(null), "saved");
  assert.equal(saveErrorCode({ code: "23505" }), "dup");
  assert.equal(saveErrorCode({ code: "P0001", message: "you can save at most 10 searches" }), "limit");
  assert.equal(saveErrorCode({ code: "PGRST205" }), "off");
  assert.equal(saveErrorCode({ code: "42501" }), "fail");
  assert.match(messageFor("dup")!, /already saved/);
  assert.equal(messageFor("<script>"), null);
  assert.equal(messageFor("toString"), null, "no inherited object keys");
  assert.equal(messageFor(undefined), null);
});

test("the migration's 10-row limit matches the app's number", () => {
  const sql = readFileSync(join(__dirname, "..", "supabase", "proposed", "20261129000018_saved_searches.sql"), "utf8");
  assert.match(sql, />= 10 then/);
});
