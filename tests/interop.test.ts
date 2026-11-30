import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { MAX_LIMIT, parseApiQuery, PUBLIC_API_SELECT, toPublicJob } from "../src/lib/public-api/core";
import { applicantsCsv, csvCell, csvFileName, icsText, interviewIcs, toCsv } from "../src/lib/interop/core";

const ROOT = path.resolve(__dirname, "..");

test("public API query: only known filters, limits clamped, text trimmed", () => {
  const q = parseApiQuery(new URLSearchParams("q=  react  native &type=internship&mode=moon&level=entry&location=Bengaluru&paid=1&limit=500&offset=-3"));
  assert.deepEqual(q, { q: "react native", type: "internship", mode: null, level: "entry", location: "Bengaluru", paid: true, limit: MAX_LIMIT, offset: 0 });
  assert.deepEqual(parseApiQuery(new URLSearchParams("")), { q: null, type: null, mode: null, level: null, location: null, paid: false, limit: 20, offset: 0 });
  assert.equal(parseApiQuery(new URLSearchParams("limit=0")).limit, 1);
  assert.equal(parseApiQuery(new URLSearchParams("paid=0")).paid, false, "paid=0 means no paid filter");
  assert.equal(parseApiQuery(new URLSearchParams("limit=1e3")).limit, 20);
  assert.equal(parseApiQuery(new URLSearchParams("q=" + "x".repeat(300))).q!.length, 100);
});

test("public API shape: public fields only, never notes, creator or applicants", () => {
  const fields = PUBLIC_API_SELECT.split(/[\s,()]+/);
  for (const hidden of ["moderation_note", "created_by", "applications", "owner_id", "status"]) assert.ok(!fields.includes(hidden), hidden);
  const j = toPublicJob({ id: "j1", title: "Web Intern", summary: "S", type: "internship", work_mode: "remote", employment: "full_time", level: "internship", location: "Bengaluru", is_paid: true, pay_min: "15000.00", pay_max: 20000, pay_period: "month", pay_currency: "INR", published_at: "2026-11-01", application_deadline: null, companies: [{ name: "Acme", slug: "acme", verification_status: "approved" }], moderation_note: "secret" }, "https://studojob.in/");
  assert.deepEqual(j, {
    id: "j1", title: "Web Intern", summary: "S", url: "https://studojob.in/jobs/j1", type: "internship", workMode: "remote", employment: "full_time", level: "internship", location: "Bengaluru",
    pay: { paid: true, min: 15000, max: 20000, period: "month", currency: "INR" },
    company: { name: "Acme", slug: "acme", verified: true, url: "https://studojob.in/companies/acme" }, publishedAt: "2026-11-01", deadline: null,
  });
  assert.equal(toPublicJob({ id: "x", title: "t" }, "s"), null, "no company: dropped");
  assert.equal(toPublicJob({ id: 1, title: "t", companies: { name: "A" } }, "s"), null);
  assert.equal(toPublicJob({ id: "x", title: "t", companies: { name: "A", verification_status: "pending" } }, "s")!.company.verified, false);
});

test("public API route: visitor client, CORS, rate limit, no cookies", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "app", "api", "v1", "jobs", "route.ts"), "utf8");
  assert.match(src, /createPublicClient\(\)/);
  assert.doesNotMatch(src, /supabase\/server|cookies\(/);
  assert.match(src, /rateLimit\(`api-v1:/);
  assert.match(src, /\.eq\("status", "published"\)/);
  assert.match(src, /export function OPTIONS/);
});

test("CSV cells: quotes, commas, new lines, and formula injection", () => {
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell(null), "");
  assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"');
  assert.equal(csvCell("two\nlines"), '"two\nlines"');
  for (const evil of ["=HYPERLINK(\"x\")", "+1+1", "-2", "@SUM(A1)", "\tTAB"]) assert.ok(csvCell(evil).replace(/^"/, "").startsWith("'"), evil);
  assert.equal(csvCell(" padded "), '" padded "');
  assert.equal(csvCell(2027), "2027");
});

test("applicants CSV: header, India dates, status labels, BOM and CRLF", () => {
  const csv = applicantsCsv([{ appliedAt: "2026-11-29T20:00:00Z", jobTitle: "Web Intern", studentName: "ஆஷா", status: "under_review", college: "PSG", degree: null, graduationYear: 2027, headline: "=cmd", coverNote: "Hi, I'm keen" }], (s) => (s === "under_review" ? "Under review" : s));
  assert.ok(csv.startsWith("﻿Applied on (India),Role,Candidate,Status,"));
  assert.ok(csv.includes("\r\n2026-11-30,Web Intern,ஆஷா,Under review,PSG,,2027,'=cmd,\"Hi, I'm keen\"\r\n"), csv);
  assert.equal(toCsv(["a"], []), "﻿a\r\n");
  assert.equal(csvFileName(new Date("2026-11-29T20:00:00Z")), "studojob-applicants-2026-11-30.csv");
});

test("calendar file: valid event, India-safe UTC times, escaped text, reminder, only https links", () => {
  const ics = interviewIcs({ id: "i1", scheduledAt: "2026-12-01T10:00:00Z", durationMinutes: 45, mode: "video", meetingLink: "https://meet.example.com/abc", location: null, title: "Data, Analyst; Intern", company: "Acme" }, "https://studojob.in", new Date("2026-11-29T00:00:00Z"))!;
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(ics.includes("DTSTART:20261201T100000Z") && ics.includes("DTEND:20261201T104500Z"));
  assert.ok(ics.includes("SUMMARY:Interview: Data\\, Analyst\\; Intern at Acme"));
  assert.ok(ics.includes("UID:i1@studojob") && ics.includes("TRIGGER:-PT30M"));
  assert.ok(ics.trimEnd().endsWith("END:VCALENDAR"));
  assert.ok(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75), "lines are folded");
  const bad = interviewIcs({ id: "i2", scheduledAt: "2026-12-01T10:00:00Z", durationMinutes: 30, mode: "video", meetingLink: "javascript:alert(1)", location: null, title: "T", company: "" }, "https://s")!;
  assert.ok(!bad.includes("javascript"));
  assert.ok(interviewIcs({ id: "i3", scheduledAt: "2026-12-01T10:00:00Z", durationMinutes: 30, mode: "onsite", meetingLink: null, location: "MG Road, Bengaluru", title: "T", company: "" }, "https://s")!.includes("LOCATION:MG Road\\, Bengaluru"));
  assert.equal(interviewIcs({ id: "i4", scheduledAt: "nope", durationMinutes: 30, mode: "phone", meetingLink: null, location: null, title: "T", company: "" }, "https://s"), null);
  assert.equal(icsText("a\\b\nc"), "a\\\\b\\nc");
});

test("caching: public reference data is cached as a visitor, never with cookies; categories come from the cache", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "lib", "cache", "public-data.ts"), "utf8");
  assert.equal((src.match(/"use cache";/g) ?? []).length, 2);
  assert.equal((src.match(/cacheLife\("hours"\)/g) ?? []).length, 2);
  assert.match(src, /createPublicClient\(\)/);
  assert.doesNotMatch(src, /supabase\/server|cookies\(|getViewer/);
  const jq = fs.readFileSync(path.join(ROOT, "src", "lib", "stage-e", "job-queries.ts"), "utf8");
  assert.match(jq, /return cachedCategories\(\);/);
  const pub = fs.readFileSync(path.join(ROOT, "src", "lib", "supabase", "public.ts"), "utf8");
  assert.match(pub, /persistSession: false/);
  assert.doesNotMatch(pub, /service_role|SERVICE_ROLE/);
});
