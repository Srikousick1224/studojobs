import assert from "node:assert/strict";
import { test } from "node:test";
import {
  METRICS, assess, detailOf, direction, formatValue, metric1Alarm, metricsSchema, parseHistory, weeklyNoteText,
  type Metrics, type SavedWeek,
} from "../src/lib/admin/metrics-core";

const def = (id: string) => METRICS.find((m) => m.id === id)!;

const sample: Metrics = {
  generated_at: "2026-11-19T07:00:00Z",
  m1: { applications: 4, replied: 2, value: 50 },
  m2: { value: 3, live_from_unverified_companies: 2 },
  m3: { value: 2 },
  m4: { value: 1 },
  m5: { applications: 6, active_listings: 3, value: 2 },
  m6: { reviews: 2, value: 7, waiting_now: 2, oldest_waiting_hours: 30 },
  m7: { upheld_reports: 1, listings: 7, value: 14.29 },
  companies_waiting: { count: 1, oldest_days: 3 },
};
const week = (takenOn: string, m1: number | null): SavedWeek => ({ takenOn, note: null, metrics: m1 === null ? null : { ...sample, m1: { applications: 10, replied: 1, value: m1 } } });

test("the seven metrics follow the plan's order, goals and direction", () => {
  assert.deepEqual(METRICS.map((m) => m.number), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(METRICS.map((m) => m.goal), [50, 30, 10, 50, 5, 24, 1]);
  assert.deepEqual(METRICS.filter((m) => m.better === "lower").map((m) => m.id), ["m6", "m7"]);
});

test("assess: at-or-above for higher-is-better, strictly under for lower-is-better, nothing invented without data", () => {
  assert.equal(assess(def("m1"), 50), "at_goal");
  assert.equal(assess(def("m1"), 49.9), "not_at_goal");
  assert.equal(assess(def("m6"), 23.9), "at_goal");
  assert.equal(assess(def("m6"), 24), "not_at_goal"); // "Under 24 hours" does not include 24
  assert.equal(assess(def("m7"), 0), "at_goal");
  assert.equal(assess(def("m7"), 1), "not_at_goal");
  assert.equal(assess(def("m1"), null), "no_data");
  assert.equal(assess(def("m6"), Number.NaN), "no_data");
});

test("formatValue: a missing number is said out loud, never shown as 0", () => {
  assert.equal(formatValue("percent", null), "Not measured yet");
  assert.equal(formatValue("percent", 33.333), "33.3%");
  assert.equal(formatValue("count", 3), "3");
  assert.equal(formatValue("ratio", 1.25), "1.3");
  assert.equal(formatValue("hours", 7), "7.0");
  assert.equal(formatValue("per100", 14.285), "14.29");
  assert.equal(formatValue("percent", 0), "0.0%");
});

test("detailOf gives the size behind each number, with correct singular and plural", () => {
  assert.equal(detailOf(sample, "m1"), "2 of 4 applications answered within 7 days.");
  assert.equal(detailOf({ ...sample, m1: { applications: 1, replied: 1, value: 100 } }, "m1"), "1 of 1 application answered within 7 days.");
  assert.equal(detailOf({ ...sample, m1: { applications: 0, replied: 0, value: null } }, "m1"), "No applications made 7 to 30 days ago yet.");
  assert.match(detailOf(sample, "m2"), /2 live listings from companies that are not verified/);
  assert.equal(detailOf({ ...sample, m2: { value: 3, live_from_unverified_companies: 0 } }, "m2"), "");
  assert.equal(detailOf(sample, "m5"), "6 applications across 3 live listings.");
  assert.equal(detailOf({ ...sample, m5: { applications: 0, active_listings: 0, value: null } }, "m5"), "No live listings yet.");
  assert.equal(detailOf({ ...sample, m6: { ...sample.m6, reviews: 0, value: null } }, "m6"), "No review finished in the last 30 days yet.");
  assert.equal(detailOf(sample, "m7"), "1 upheld report, 7 listings published in the last 30 days.");
});

test("direction: needs two weeks, uses the last four, ignores gaps, respects which way is good", () => {
  assert.equal(direction([], "higher"), "not_enough");
  assert.equal(direction([40], "higher"), "not_enough");
  assert.equal(direction([null, 40, null], "higher"), "not_enough");
  assert.equal(direction([30, 35, 45], "higher"), "improving");
  assert.equal(direction([45, 35, 30], "higher"), "worsening");
  assert.equal(direction([30, 22, 12], "lower"), "improving"); // hours going down is good
  assert.equal(direction([12, 22, 30], "lower"), "worsening");
  assert.equal(direction([48, 48.5, 49], "higher"), "flat");   // under 5%
  assert.equal(direction([10, 10], "higher"), "flat");
  assert.equal(direction([0, 1], "higher"), "improving");
  assert.equal(direction([5, 5, 5, 5, 1, 2, 3, 4], "higher"), "improving"); // only the last four count: 1 -> 4
});

test("metric 1 alarm: only after a month of weekly saves, all under 30%, and today under 30% too", () => {
  const today = "2026-11-19";
  const four = [week("2026-10-29", 20), week("2026-11-05", 25), week("2026-11-12", 10), week("2026-11-19", 28)];
  assert.equal(metric1Alarm(four, 27, today), true);
  assert.equal(metric1Alarm(four, null, today), true, "no number today does not hide a month of low numbers");
  assert.equal(metric1Alarm(four, 35, today), false, "today is back above 30%");
  assert.equal(metric1Alarm(four.slice(1), 27, today), false, "only 3 saves");
  assert.equal(metric1Alarm([week("2026-11-12", 20), week("2026-11-14", 20), week("2026-11-16", 20), week("2026-11-19", 20)], 20, today), false, "four saves in one week are not a month");
  assert.equal(metric1Alarm([...four.slice(0, 3), week("2026-11-19", 55)], 27, today), false, "one week above 30%");
  assert.equal(metric1Alarm([week("2026-10-29", 20), week("2026-11-05", null), week("2026-11-12", 10), week("2026-11-19", 28)], 27, today), false, "a week with no valid number is not counted as low");
  assert.equal(metric1Alarm([week("2026-09-01", 5), week("2026-09-08", 5), week("2026-09-15", 5), week("2026-09-22", 5)], 5, today), false, "old saves are outside the month");
});

test("parseHistory: oldest first, invalid rows skipped, a changed shape keeps the date but not the numbers", () => {
  const rows = [
    { taken_on: "2026-11-12", note: "later", numbers: sample },
    { taken_on: "2026-11-05", note: null, numbers: { m3: { value: 1 } } },
    { taken_on: "not a date", note: null, numbers: sample },
    "garbage",
  ];
  const weeks = parseHistory(rows);
  assert.deepEqual(weeks.map((w) => w.takenOn), ["2026-11-05", "2026-11-12"]);
  assert.equal(weeks[0].metrics, null);
  assert.equal(weeks[1].metrics?.m3.value, 2);
  assert.equal(weeks[1].note, "later");
  assert.deepEqual(parseHistory(null), []);
  assert.deepEqual(parseHistory({}), []);
});

test("metricsSchema accepts what the database sends and rejects a wrong shape", () => {
  assert.equal(metricsSchema.safeParse(sample).success, true);
  assert.equal(metricsSchema.safeParse({ ...sample, m1: { applications: "4", replied: 2, value: 50 } }).success, false);
  assert.equal(metricsSchema.safeParse({ ...sample, m6: undefined }).success, false);
  assert.equal(metricsSchema.safeParse(null).success, false);
  assert.equal(metricsSchema.safeParse({ ...sample, m1: { applications: 0, replied: 0, value: null } }).success, true);
});

test("weekly note: every metric on its own line with the goal and status, waiting items, and two questions to fill in", () => {
  const text = weeklyNoteText(sample, "2026-11-19");
  const lines = text.split("\n");
  assert.equal(lines[0], "StudoJob weekly note, 19 Nov 2026");
  assert.ok(lines.includes("1. Replied applications: 50.0% (goal: 50% or more) - At goal"));
  assert.ok(lines.includes("2. Active listings: 3 (goal: 30) - Not at goal yet"));
  assert.ok(lines.includes("5. Applications per live listing: 2.0 applications per listing (goal: 5 or more) - Not at goal yet"));
  assert.ok(lines.includes("6. Time to first review: 7.0 hours (goal: Under 24 hours) - At goal"));
  assert.ok(lines.includes("7. Scam reports per 100 listings: 14.29 per 100 listings (goal: Under 1) - Not at goal yet"));
  assert.ok(lines.includes("   2 of 4 applications answered within 7 days."));
  assert.ok(text.includes("Waiting for a moderator now: 2 listings (oldest 30.0 hours), 1 company verification (oldest 3.0 days)."));
  assert.ok(text.includes("What we learned this week:") && text.includes("What we change next week:"));
  const empty: Metrics = { ...sample, m1: { applications: 0, replied: 0, value: null }, m6: { reviews: 0, value: null, waiting_now: 0, oldest_waiting_hours: null }, companies_waiting: { count: 0, oldest_days: null } };
  const t2 = weeklyNoteText(empty, "2026-11-19");
  assert.ok(t2.includes("1. Replied applications: not measured yet (goal: 50% or more) - Not measured yet"));
  assert.ok(t2.includes("Waiting for a moderator now: no listings, no company verifications."));
});
