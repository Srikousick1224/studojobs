import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chunk, mergePaged, readAllPages, type PageFetcher } from "../src/lib/account/paged-read";
import { section } from "../src/lib/account/export-shape";

/**
 * A pretend hosted API: `total` rows with ids 0..total-1, and a "Max rows" cap that cuts every answer, whatever range was asked for.
 * (The real default cap is 1000; the project owner can lower it.)
 */
function fakeApi(total: number, cap: number, opts: { failOnCall?: number; ignoreRange?: boolean } = {}) {
  const calls: Array<[number, number]> = [];
  const fetchPage: PageFetcher = async (from, to) => {
    calls.push([from, to]);
    if (opts.failOnCall === calls.length) return { data: null, error: new Error("boom") };
    const start = opts.ignoreRange ? 0 : from;
    const end = Math.min(opts.ignoreRange ? cap - 1 : to, start + cap - 1, total - 1);
    const data: Array<{ id: number }> = [];
    for (let i = start; i <= end; i++) data.push({ id: i });
    return { data, error: null };
  };
  return { fetchPage, calls };
}
const ids = (rows: Array<Record<string, unknown>> | null) => (rows ?? []).map((r) => r.id);
const seq = (n: number) => Array.from({ length: n }, (_, i) => i);

test("paged read: a section bigger than the hosted cap comes back complete, in order, once each", async () => {
  const api = fakeApi(2500, 1000);
  const res = await readAllPages(api.fetchPage);
  assert.equal(res.error, null);
  assert.equal(res.truncated, false);
  assert.deepEqual(ids(res.data), seq(2500));
});

test("paged read: a cap LOWER than the page size loses nothing (the next page starts after the rows received)", async () => {
  // Asking for 500 and getting 100 back must not make the reader jump to row 500: that would skip 400 rows with no error at all.
  const res = await readAllPages(fakeApi(950, 100).fetchPage);
  assert.equal(res.truncated, false);
  assert.deepEqual(ids(res.data), seq(950));
});

test("paged read: it stops on an empty page, not on a short one", async () => {
  // A cap of 100 makes every page "short" compared with the 500 asked for; only the empty page means the end.
  const api = fakeApi(250, 100);
  const res = await readAllPages(api.fetchPage);
  assert.deepEqual(ids(res.data), seq(250));
  assert.deepEqual(api.calls, [[0, 499], [100, 599], [200, 699], [250, 749]]);
});

test("paged read: empty sections and exact multiples of the page size", async () => {
  assert.deepEqual(await readAllPages(fakeApi(0, 1000).fetchPage), { data: [], error: null, truncated: false });
  for (const total of [1, 499, 500, 501, 1000, 1001]) {
    const res = await readAllPages(fakeApi(total, 1000).fetchPage);
    assert.deepEqual(ids(res.data), seq(total), `total ${total}`);
    assert.equal(res.truncated, false, `total ${total}`);
  }
});

test("paged read: a failure on any page makes the section unavailable, never half complete", async () => {
  const res = await readAllPages(fakeApi(2500, 1000, { failOnCall: 3 }).fetchPage);
  assert.equal(res.data, null);
  assert.ok(res.error);
  assert.deepEqual(section(res), { unavailable: true });
  const none = await readAllPages(async () => ({ data: null, error: null }));
  assert.equal(none.data, null);
  assert.ok(none.error, "no data and no error is still an error");
});

test("paged read: the hard row limit is reported honestly (exactly at the limit is complete, one more is not)", async () => {
  const at = await readAllPages(fakeApi(1000, 1000).fetchPage, { rowLimit: 1000, pageSize: 500 });
  assert.equal(at.truncated, false);
  assert.equal(at.data?.length, 1000);
  const over = await readAllPages(fakeApi(1001, 1000).fetchPage, { rowLimit: 1000, pageSize: 500 });
  assert.equal(over.truncated, true);
  assert.equal(over.data?.length, 1000);
  assert.deepEqual(section(over), { rows: seq(1000).map((id) => ({ id })), truncated: true });
  // if the last look fails we cannot know, so we say "maybe more"
  const probeFails = await readAllPages(fakeApi(1000, 1000, { failOnCall: 3 }).fetchPage, { rowLimit: 1000, pageSize: 500 });
  assert.equal(probeFails.truncated, true);
  assert.equal(probeFails.data?.length, 1000);
});

test("paged read: it cannot loop forever if the server ignores the range", async () => {
  const api = fakeApi(5000, 100, { ignoreRange: true });
  const res = await readAllPages(api.fetchPage, { rowLimit: 100_000, maxPages: 10 });
  assert.equal(res.truncated, true);
  assert.ok(api.calls.length <= 11, `made ${api.calls.length} requests`);
});

test("paged read: merge keeps order, flags truncation, and one failure fails the section", () => {
  const ok = (a: number[], truncated = false) => ({ data: a.map((id) => ({ id })), error: null, truncated });
  assert.deepEqual(ids(mergePaged([ok([1, 2]), ok([3])]).data), [1, 2, 3]);
  assert.equal(mergePaged([ok([1]), ok([2], true)]).truncated, true);
  assert.equal(mergePaged([ok([1]), ok([2])]).truncated, false);
  assert.deepEqual(mergePaged([]), { data: [], error: null, truncated: false });
  const failed = mergePaged([ok([1]), { data: null, error: new Error("x"), truncated: false }]);
  assert.equal(failed.data, null);
  assert.ok(failed.error);
});

test("paged read: chunk splits an id list into short groups", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 100), []);
  assert.deepEqual(chunk([1, 2], 0), [[1], [2]], "a size below 1 is treated as 1, not an endless loop");
  assert.equal(chunk(seq(250), 100).length, 3);
});

test("export route guard: every table read in the download is paged (a bare read would be cut at the hosted cap again)", () => {
  const src = readFileSync(join(process.cwd(), "src/app/api/account/export/route.ts"), "utf8");
  const reads = (src.match(/supabase\s*\.from\(/g) ?? []).length;
  const ranged = (src.match(/\.range\(/g) ?? []).length;
  assert.ok(reads >= 2, "the route reads tables through supabase.from(...)");
  assert.equal(ranged, reads, "every supabase.from(...) read must end in .range(...) inside readAllPages (see src/lib/account/paged-read.ts)");
  assert.match(src, /readAllPages\(/);
  assert.doesNotMatch(src, /Promise\.all\(\[\s*supabase/, "do not start unpaged reads with supabase.from(...) inside Promise.all");
});
