import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReport, cached, probeDatabase, shortRelease, statusFor } from "../src/lib/health/health-core";

test("statusFor: 200 only when the database answered; everything else is 503 so a monitor alerts", () => {
  assert.equal(statusFor("ok"), 200);
  assert.equal(statusFor("unavailable"), 503);
  assert.equal(statusFor("not_configured"), 503);
});

test("shortRelease: seven characters of a real commit id, otherwise 'unknown'", () => {
  assert.equal(shortRelease("0123456789abcdef0123456789abcdef01234567"), "0123456");
  assert.equal(shortRelease("ABCDEF1234"), "abcdef1");
  assert.equal(shortRelease("abcdef1"), "abcdef1");
  for (const bad of [undefined, "", "   ", "abc", "abcdef", "not-a-sha-at-all", 'abcdef1"><script>alert(1)</script>', "g123456789"]) {
    assert.equal(shortRelease(bad), "unknown", String(bad));
  }
});

test("buildReport: exactly these fields, nothing more (no address, key, error text or user can leak)", () => {
  const r = buildReport({ environment: "staging", sha: "abcdef1234", database: "ok", now: new Date("2026-11-20T07:14:05.123Z") });
  assert.deepEqual(Object.keys(r).sort(), ["app", "database", "environment", "ok", "release", "time"]);
  assert.deepEqual(r, { ok: true, app: "studojob", environment: "staging", release: "abcdef1", database: "ok", time: "2026-11-20T07:14:05.123Z" });
});

test("buildReport: ok is true only when the database is ok", () => {
  const base = { environment: "production" as const, sha: undefined, now: new Date(0) };
  assert.equal(buildReport({ ...base, database: "ok" }).ok, true);
  assert.equal(buildReport({ ...base, database: "unavailable" }).ok, false);
  assert.equal(buildReport({ ...base, database: "not_configured" }).ok, false);
  assert.equal(buildReport({ ...base, database: "ok" }).release, "unknown");
});

test("probeDatabase: a read with no error is 'ok'", async () => {
  assert.equal(await probeDatabase(async () => ({ error: null }), 500), "ok");
});

test("probeDatabase: an error is 'unavailable', and the log gets the error CODE only, never its message", async () => {
  const logged: string[] = [];
  const state = await probeDatabase(async () => ({ error: { code: "42P01", message: "relation \"public.jobs\" does not exist at https://secret-project.supabase.co" } }), 500, (w) => logged.push(w));
  assert.equal(state, "unavailable");
  assert.deepEqual(logged, ["42P01"]);
  assert.ok(!logged.join(" ").includes("secret-project"));
});

test("probeDatabase: an error without a code is logged as 'error'", async () => {
  const logged: string[] = [];
  assert.equal(await probeDatabase(async () => ({ error: { message: "boom" } }), 500, (w) => logged.push(w)), "unavailable");
  assert.deepEqual(logged, ["error"]);
});

test("probeDatabase: a read that throws is 'unavailable' (logged by error name only)", async () => {
  const logged: string[] = [];
  const state = await probeDatabase(async () => { throw new TypeError("fetch failed: connect ECONNREFUSED 10.0.0.5:5432"); }, 500, (w) => logged.push(w));
  assert.equal(state, "unavailable");
  assert.deepEqual(logged, ["TypeError"]);
});

test("probeDatabase: a database that never answers cannot hang the check (answer after the timeout)", async () => {
  const logged: string[] = [];
  const started = Date.now();
  const state = await probeDatabase(() => new Promise(() => {}), 40, (w) => logged.push(w));
  assert.equal(state, "unavailable");
  assert.deepEqual(logged, ["timeout"]);
  assert.ok(Date.now() - started < 1000);
});

test("probeDatabase: a fast answer does not leave the timer running", async () => {
  const before = process.getActiveResourcesInfo().filter((r) => r === "Timeout").length;
  await probeDatabase(async () => ({ error: null }), 60_000);
  const after = process.getActiveResourcesInfo().filter((r) => r === "Timeout").length;
  assert.ok(after <= before, `timers before ${before}, after ${after}`);
});

test("cached: an answer is reused until it is older than the period, then recomputed", async () => {
  let clock = 1000, calls = 0;
  const get = cached(async () => ++calls, 10_000, () => clock);
  assert.equal(await get(), 1);
  clock += 9_999;
  assert.equal(await get(), 1);
  assert.equal(calls, 1);
  clock += 1; // exactly 10 seconds old: stale
  assert.equal(await get(), 2);
  assert.equal(calls, 2);
});

test("cached: requests at the same moment share ONE read", async () => {
  let calls = 0, release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const get = cached(async () => { calls++; await gate; return "x"; }, 10_000, () => 0);
  const all = Promise.all([get(), get(), get(), get()]);
  release();
  assert.deepEqual(await all, ["x", "x", "x", "x"]);
  assert.equal(calls, 1);
});

test("cached: after a failed read the next request tries again (a failure is not remembered)", async () => {
  let calls = 0;
  const get = cached(async () => { calls++; if (calls === 1) throw new Error("first read failed"); return "ok"; }, 10_000, () => 0);
  await assert.rejects(get(), /first read failed/);
  assert.equal(await get(), "ok");
  assert.equal(calls, 2);
});
