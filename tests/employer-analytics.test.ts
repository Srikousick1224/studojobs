import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { dailySeries, hoursText, istDay, listingStats, looksLikeBot, summary, tips, type AApp, type AView } from "../src/lib/analytics/core";

const NOW = Date.parse("2026-11-29T12:00:00Z"); // 17:30 in India
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const jobs = [{ id: "a", title: "Web Intern", status: "published" }, { id: "b", title: "Data Intern", status: "published" }];
const apps: AApp[] = [
  { jobId: "a", status: "applied", appliedAt: ago(8) },
  { jobId: "a", status: "applied", appliedAt: ago(6.9) },
  { jobId: "a", status: "shortlisted", appliedAt: ago(10) },
  { jobId: "b", status: "rejected", appliedAt: ago(1) },
];
const views: AView[] = [
  { jobId: "a", day: istDay(NOW), views: 60 },
  { jobId: "a", day: istDay(NOW - 29 * 86_400_000), views: 40 },
  { jobId: "a", day: istDay(NOW - 30 * 86_400_000), views: 1000 },
  { jobId: "b", day: istDay(NOW), views: 5 },
];

test("istDay uses India time (UTC+5:30)", () => {
  assert.equal(istDay(Date.parse("2026-11-29T18:29:00Z")), "2026-11-29");
  assert.equal(istDay(Date.parse("2026-11-29T18:30:00Z")), "2026-11-30");
});

test("per-listing numbers: 30-day views, conversion, waiting 7+ days", () => {
  const [a, b] = listingStats(jobs, apps, views, [{ jobId: "a", applications: 3, answered: 1, medianHours: 20 }], NOW);
  assert.equal(a.views30, 100, "30 India days including today; the 31st day is left out");
  assert.equal(a.applications, 3);
  assert.equal(a.conversion, 3);
  assert.equal(a.waiting7, 1, "only 'applied' and 7 or more days old");
  assert.equal(a.answeredPct, 33.3);
  assert.equal(a.medianHours, 20);
  assert.equal(b.answeredPct, null, "no answer data: unknown, not 0");
  assert.equal(b.conversion, 20);
});

test("without migration 021 views are unknown (null), never 0", () => {
  const [a] = listingStats(jobs, apps, null, null, NOW);
  assert.equal(a.views30, null);
  assert.equal(a.conversion, null);
  assert.equal(summary(listingStats(jobs, apps, null, null, NOW), apps).views30, null);
});

test("no views: conversion is unknown, not a division by zero", () => {
  assert.equal(listingStats(jobs, [], [], null, NOW)[0].conversion, null);
});

test("summary adds up only the employer's listings and builds the status funnel", () => {
  const s = summary(listingStats(jobs, apps, views, null, NOW), [...apps, { jobId: "zzz", status: "selected", appliedAt: ago(1) }]);
  assert.equal(s.views30, 105);
  assert.equal(s.applications, 4);
  assert.equal(s.waiting7, 1);
  assert.deepEqual(s.funnel, [{ status: "applied", count: 2 }, { status: "shortlisted", count: 1 }, { status: "rejected", count: 1 }]);
});

test("14-day series: oldest first, India days, applications per day", () => {
  const s = dailySeries(apps, views, NOW);
  assert.equal(s.length, 14);
  assert.equal(s[13].day, istDay(NOW));
  assert.equal(s[13].views, 65);
  assert.equal(s[12].applications, 1);
  assert.equal(dailySeries(apps, null, NOW)[13].views, null);
});

test("tips: waiting students, views without applications, few views, slow answers", () => {
  const t = tips([
    { id: "a", title: "Web Intern", status: "published", views30: 200, applications: 2, conversion: 1, answeredPct: 50, medianHours: 100, waiting7: 2 },
    { id: "b", title: "Quiet", status: "published", views30: 3, applications: 0, conversion: 0, answeredPct: null, medianHours: null, waiting7: 0 },
    { id: "c", title: "Closed one", status: "closed", views30: 0, applications: 0, conversion: null, answeredPct: null, medianHours: null, waiting7: 0 },
  ]);
  assert.match(t[0], /2 students have waited/);
  assert.ok(t.some((x) => /gets views but few/.test(x)));
  assert.ok(t.some((x) => /Quiet.*few views/.test(x)));
  assert.ok(t.some((x) => /about 4 days/.test(x)));
  assert.equal(t.some((x) => /Closed one/.test(x)), false, "closed listings get no tips");
});

test("hoursText and bot check", () => {
  assert.equal(hoursText(null), "—");
  assert.equal(hoursText(20.4), "20 h");
  assert.equal(hoursText(72), "3 days");
  assert.equal(looksLikeBot(null), true);
  assert.equal(looksLikeBot("Googlebot/2.1"), true);
  assert.equal(looksLikeBot("WhatsApp/2.23"), true);
  assert.equal(looksLikeBot("Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile"), false);
});

test("My jobs and the edit page filter by the employer's own companies (bug found 2026-11-29)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "lib", "stage-e", "job-queries.ts"), "utf8");
  const body = (name: string) => src.slice(src.indexOf(`export async function ${name}`), src.indexOf("\n}\n", src.indexOf(`export async function ${name}`)));
  for (const fn of ["listMyJobs", "getMyJob"]) assert.match(body(fn), /\.in\("company_id", companyIds\)/, fn);
  assert.match(body("myCompanyIds"), /\.eq\("owner_id", viewer\.id\)/);
});
