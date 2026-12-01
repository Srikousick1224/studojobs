import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readRateHit } from "../src/lib/security/rate-core";
import { redact, safeRoute, toErrorEvent, webhookUrl } from "../src/lib/observability/error-event";
import { buildMessage, cronAllowed, maskEmail, pickDriver } from "../src/lib/email/core";
import { compareSnapshots, sameDatabase } from "../scripts/staging/backup-restore-check.mjs";

const ROOT = path.resolve(__dirname, "..");

test("readRateHit understands rate_hit()'s answer and refuses anything else", () => {
  assert.deepEqual(readRateHit([{ ok: true, retry_after_seconds: 0 }]), { ok: true, retryAfterSec: 0 });
  assert.deepEqual(readRateHit([{ ok: false, retry_after_seconds: 125.2 }]), { ok: false, retryAfterSec: 126 });
  assert.deepEqual(readRateHit({ ok: false, retry_after_seconds: null }), { ok: false, retryAfterSec: 60 }, "a refusal always waits");
  for (const bad of [null, [], [{}], [{ ok: "yes" }], "x"]) assert.equal(readRateHit(bad), null);
});

test("every per-person limit uses the shared limiter (no plain in-memory call left for signed-in actions)", () => {
  const files = ["src/app/api/account/export/route.ts", "src/lib/account/delete-actions.ts", "src/lib/report/actions.ts", "src/lib/settings/actions.ts", "src/lib/stage-e/interview-actions.ts", "src/lib/stage-e/job-actions.ts", "src/lib/student/resume-actions.ts"];
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.match(src, /await sharedRateLimit\("/, f);
    assert.doesNotMatch(src, /[^d]rateLimit\(`/, f);
  }
});

test("error events are redacted: no e-mail, phone, token, id or query string", () => {
  // Fake token and key, built from pieces so the repository's secret scanner does not mistake them for real ones.
  const fakeJwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "abcdefghijklmnop"].join(".");
  const fakeKey = ["sb", "secret", "abcdefghijklmnop"].join("_");
  const msg = `Failed for asha@gmail.com +91 98765 43210 token ${fakeJwt} key ${fakeKey} job 3f2a1b4c-1111-4222-8333-444455556666`;
  const r = redact(msg);
  for (const leak of ["asha@gmail.com", "98765", "eyJhbGci", "sb_secret_abc", "3f2a1b4c"]) assert.ok(!r.includes(leak), leak);
  assert.equal(safeRoute("/jobs/3f2a1b4c-1111-4222-8333-444455556666?q=asha#x"), "/jobs/[id]");
  const e = toErrorEvent(Object.assign(new Error("boom for a@b.co"), { digest: "123" }), { path: "/student?x=1", method: "post" }, { routerKind: "App Router", routeType: "render" }, { NEXT_PUBLIC_APP_ENV: "staging", VERCEL_GIT_COMMIT_SHA: "abcdef1234567890" }, new Date("2026-11-29T00:00:00Z"));
  assert.deepEqual(e, { at: "2026-11-29T00:00:00.000Z", app: "studojob", env: "staging", release: "abcdef123456", message: "boom for [email]", digest: "123", method: "POST", route: "/student", kind: "App Router:render" });
  assert.equal(toErrorEvent("x".repeat(900), {}, undefined, {}).message.length <= 500, true);
  assert.ok(!JSON.stringify(e).includes("cookie"));
});

test("the error webhook must be https", () => {
  assert.equal(webhookUrl({ ERROR_WEBHOOK_URL: "https://hooks.example.com/x" }), "https://hooks.example.com/x");
  for (const bad of ["http://hooks.example.com", "javascript:alert(1)", "not a url", "", undefined]) assert.equal(webhookUrl({ ERROR_WEBHOOK_URL: bad }), null, String(bad));
});

test("instrumentation.ts never throws and uses the redacted event", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "instrumentation.ts"), "utf8");
  assert.match(src, /toErrorEvent\(/);
  assert.match(src, /catch \{/);
  assert.match(src, /AbortSignal\.timeout\(3000\)/);
});

test("e-mail: escaped HTML, only our own links, a way to turn e-mails off", () => {
  const m = buildMessage({ id: 1, email: "a@b.co", full_name: "Asha Rao", subject: "<b>New</b> update", body: "Hi & bye", link: "/student/applications" }, "https://studojob.in/");
  assert.equal(m.to, "a@b.co");
  assert.match(m.text, /^Hi Asha,/);
  assert.match(m.text, /https:\/\/studojob\.in\/student\/applications/);
  assert.ok(m.html.includes("&lt;b&gt;New&lt;/b&gt;") && !m.html.includes("<b>New"));
  assert.ok(m.html.includes("Hi &amp; bye"));
  assert.match(m.text, /Turn e-mails off: https:\/\/studojob\.in\/settings/);
  for (const evil of ["//evil.com/x", "https://evil.com", "javascript:alert(1)"]) assert.ok(!buildMessage({ id: 1, email: "a@b.co", full_name: null, subject: "s", body: "", link: evil }, "https://studojob.in").text.includes("evil"), evil);
  assert.match(buildMessage({ id: 1, email: "a@b.co", full_name: null, subject: "s", body: "", link: null }, "https://studojob.in").text, /^Hi there,/);
});

test("e-mail: masked in logs; console driver unless Resend is fully set", () => {
  assert.equal(maskEmail("asha.rao@gmail.com"), "a***@gmail.com");
  assert.equal(maskEmail("nope"), "***");
  assert.equal(pickDriver({}), "console");
  assert.equal(pickDriver({ EMAIL_DRIVER: "resend", RESEND_API_KEY: "k" }), "console", "no sender address: stay safe");
  assert.equal(pickDriver({ EMAIL_DRIVER: "resend", RESEND_API_KEY: "k", EMAIL_FROM: "StudoJob <hi@studojob.in>" }), "resend");
});

test("cron: exact bearer secret only; a missing or short secret refuses everyone", () => {
  const s = "s".repeat(32);
  assert.equal(cronAllowed(`Bearer ${s}`, s), true);
  assert.equal(cronAllowed(`Bearer ${s}x`, s), false);
  assert.equal(cronAllowed(`bearer ${s}`, s), false);
  assert.equal(cronAllowed(null, s), false);
  assert.equal(cronAllowed("Bearer ", ""), false);
  assert.equal(cronAllowed("Bearer short", "short"), false);
  assert.equal(cronAllowed("Bearer undefined", undefined), false);
});

test("backup check: refuses the same database, finds missing rows, tables, policies and RLS", () => {
  assert.equal(sameDatabase("postgres://a@h:5432/db", "postgres://b@h/db"), true);
  assert.equal(sameDatabase("postgres://a@h:5432/db", "postgres://a@h:5432/db_restored"), false);
  assert.equal(sameDatabase("nonsense", "postgres://h/db"), true, "unreadable: refuse");
  const src = { counts: { "public.jobs": 3, "public.skills": 2 }, rls: ["public.jobs"], policies: ["public.jobs:read"], functions: ["public.f"] };
  assert.deepEqual(compareSnapshots(src, src), []);
  const d = compareSnapshots(src, { counts: { "public.jobs": 2 }, rls: [], policies: [], functions: [] });
  assert.equal(d.length, 5, d.join(" | "));
});

test("k6: public pages only, and it refuses addresses that look like production", () => {
  const k6 = fs.readFileSync(path.join(ROOT, "scripts", "load", "k6-smoke.js"), "utf8");
  const re = new RegExp(k6.match(/if \(!(\/.+\/i)\.test\(BASE\)\)/)![1].slice(1, -2), "i");
  for (const ok of ["http://localhost:3060", "https://staging.studojob.in", "https://studojob-git-x-preview.vercel.app"]) assert.equal(re.test(ok), true, ok);
  for (const bad of ["https://studojob.in", "http://staging.studojob.in", "https://www.example.com"]) assert.equal(re.test(bad), false, bad);
  assert.doesNotMatch(k6, /\/student|\/employer|\/admin|\/api\/account/);
});
