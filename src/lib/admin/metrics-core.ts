import { z } from "zod";

/**
 * The seven weekly numbers from section 9 of the Big Engineering Plan: definitions, goals, wording and the rules for reading them.
 * Pure functions only (no database, no "server-only"), so they are unit-tested in tests/metrics-core.test.ts.
 * The numbers themselves come from the database function public.admin_metrics() (migration 014).
 * The goals are the plan's PROPOSAL for a first beta (decision B in docs/DECISIONS_PENDING.md), not facts: change them here when decided.
 */

const n = z.number();
const nn = z.number().nullable();

/** What public.admin_metrics() returns. Strict on purpose: if the database changes shape, the page says so instead of showing wrong numbers. */
export const metricsSchema = z.object({
  generated_at: z.string(),
  m1: z.object({ applications: n, replied: n, value: nn }),
  m2: z.object({ value: n, live_from_unverified_companies: n }),
  m3: z.object({ value: n }),
  m4: z.object({ value: n }),
  m5: z.object({ applications: n, active_listings: n, value: nn }),
  m6: z.object({ reviews: n, value: nn, waiting_now: n, oldest_waiting_hours: nn }),
  m7: z.object({ upheld_reports: n, listings: n, value: nn }),
  companies_waiting: z.object({ count: n, oldest_days: nn }),
});
export type Metrics = z.infer<typeof metricsSchema>;

export const historyRowSchema = z.object({
  taken_on: z.string().regex(/^\d{4}-\d{2}-\d{2}/),
  note: z.string().nullable(),
  numbers: z.unknown(),
});

export type MetricId = "m1" | "m2" | "m3" | "m4" | "m5" | "m6" | "m7";
export type Unit = "percent" | "count" | "ratio" | "hours" | "per100";

export interface MetricDef {
  id: MetricId;
  number: number;
  title: string;
  meaning: string;
  unit: Unit;
  better: "higher" | "lower";
  goal: number;
  goalText: string;
}

export const METRICS: MetricDef[] = [
  { id: "m1", number: 1, title: "Replied applications", meaning: "Applications from 7 to 30 days ago where an employer moved the status within 7 days. The number that matters most.", unit: "percent", better: "higher", goal: 50, goalText: "50% or more" },
  { id: "m2", number: 2, title: "Active listings", meaning: "Live, not past the deadline, and from a company a person has verified.", unit: "count", better: "higher", goal: 30, goalText: "30" },
  { id: "m3", number: 3, title: "Verified employers", meaning: "Companies a person has approved.", unit: "count", better: "higher", goal: 10, goalText: "10" },
  { id: "m4", number: 4, title: "Students with a complete profile", meaning: "Name, education, at least one skill and one resume.", unit: "count", better: "higher", goal: 50, goalText: "50" },
  { id: "m5", number: 5, title: "Applications per live listing", meaning: "Applications in the last 30 days, divided by live listings.", unit: "ratio", better: "higher", goal: 5, goalText: "5 or more" },
  { id: "m6", number: 6, title: "Time to first review", meaning: "Average hours from submitted to approved or rejected, for decisions in the last 30 days.", unit: "hours", better: "lower", goal: 24, goalText: "Under 24 hours" },
  { id: "m7", number: 7, title: "Scam reports per 100 listings", meaning: "Reports a moderator upheld in the last 30 days, per 100 listings published in that time.", unit: "per100", better: "lower", goal: 1, goalText: "Under 1" },
];

export const UNIT_TEXT: Record<Unit, string> = {
  percent: "of applications",
  count: "",
  ratio: "applications per listing",
  hours: "hours",
  per100: "per 100 listings",
};

export function formatValue(unit: Unit, value: number | null): string {
  if (value === null || Number.isNaN(value)) return "Not measured yet";
  switch (unit) {
    case "percent": return `${value.toFixed(1)}%`;
    case "count": return String(Math.round(value));
    case "ratio": return value.toFixed(1);
    case "hours": return value.toFixed(1);
    case "per100": return value.toFixed(2);
  }
}

export type Assessment = "no_data" | "at_goal" | "not_at_goal";

/** "Higher is better" metrics reach the goal at or above it; "lower is better" ones must be strictly under it (the plan says "Under 24 hours"). */
export function assess(def: MetricDef, value: number | null): Assessment {
  if (value === null || Number.isNaN(value)) return "no_data";
  if (def.better === "higher") return value >= def.goal ? "at_goal" : "not_at_goal";
  return value < def.goal ? "at_goal" : "not_at_goal";
}

export const ASSESSMENT_TEXT: Record<Assessment, string> = {
  no_data: "Not measured yet",
  at_goal: "At goal",
  not_at_goal: "Not at goal yet",
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** One plain sentence with the counts behind a number, so a percentage is never shown without its size. */
export function detailOf(m: Metrics, id: MetricId): string {
  switch (id) {
    case "m1":
      return m.m1.applications === 0
        ? "No applications made 7 to 30 days ago yet."
        : `${m.m1.replied} of ${plural(m.m1.applications, "application", "applications")} answered within 7 days.`;
    case "m2":
      return m.m2.live_from_unverified_companies > 0
        ? `Not counted: ${plural(m.m2.live_from_unverified_companies, "live listing", "live listings")} from companies that are not verified. Check them.`
        : "";
    case "m5":
      return m.m5.active_listings === 0
        ? "No live listings yet."
        : `${plural(m.m5.applications, "application", "applications")} across ${plural(m.m5.active_listings, "live listing", "live listings")}.`;
    case "m6":
      return m.m6.reviews === 0
        ? "No review finished in the last 30 days yet."
        : `${plural(m.m6.reviews, "decision", "decisions")} in the last 30 days.`;
    case "m7":
      return `${plural(m.m7.upheld_reports, "upheld report", "upheld reports")}, ${plural(m.m7.listings, "listing", "listings")} published in the last 30 days.`;
    default:
      return "";
  }
}

export interface SavedWeek {
  takenOn: string; // YYYY-MM-DD
  note: string | null;
  metrics: Metrics | null; // null when an old snapshot no longer matches the current shape
}

/** Rows from public.admin_metric_history (newest first) -> weeks oldest first. Rows that are not valid are skipped, never guessed. */
export function parseHistory(rows: unknown): SavedWeek[] {
  if (!Array.isArray(rows)) return [];
  const weeks: SavedWeek[] = [];
  for (const row of rows) {
    const r = historyRowSchema.safeParse(row);
    if (!r.success) continue;
    const m = metricsSchema.safeParse(r.data.numbers);
    weeks.push({ takenOn: r.data.taken_on.slice(0, 10), note: r.data.note, metrics: m.success ? m.data : null });
  }
  return weeks.sort((a, b) => a.takenOn.localeCompare(b.takenOn));
}

export type Direction = "improving" | "worsening" | "flat" | "not_enough";

export const DIRECTION_TEXT: Record<Direction, string> = {
  improving: "Improving",
  worsening: "Getting worse",
  flat: "About the same",
  not_enough: "Save two or more weeks to see a direction",
};

/**
 * Direction over the saved weeks (oldest first, the plan says look at about 3 weeks, so at most the last 4 saves).
 * "About the same" means the change is under 5% of the larger value.
 */
export function direction(values: (number | null)[], better: "higher" | "lower"): Direction {
  const recent = values.slice(-4).filter((v): v is number => v !== null && !Number.isNaN(v));
  if (recent.length < 2) return "not_enough";
  const first = recent[0], last = recent[recent.length - 1];
  const change = last - first;
  const band = 0.05 * Math.max(Math.abs(first), Math.abs(last));
  if (Math.abs(change) <= band) return "flat";
  const up = change > 0;
  return up === (better === "higher") ? "improving" : "worsening";
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/**
 * The plan's rule: "If metric 1 stays under 30% for a month, stop adding features and fix the supply side first."
 * True when at least 4 saved weeks inside the last 31 days (spanning 21 days or more) are all under 30%, and so is today's number.
 */
export function metric1Alarm(weeks: SavedWeek[], current: number | null, todayIso: string): boolean {
  const recent = weeks
    .filter((w) => daysBetween(w.takenOn, todayIso) <= 31 && daysBetween(w.takenOn, todayIso) >= 0 && w.metrics?.m1.value != null)
    .sort((a, b) => a.takenOn.localeCompare(b.takenOn));
  if (recent.length < 4) return false;
  if (daysBetween(recent[0].takenOn, recent[recent.length - 1].takenOn) < 21) return false;
  if (!recent.every((w) => (w.metrics?.m1.value ?? 100) < 30)) return false;
  return current === null || current < 30;
}

export function formatDay(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Plain text for the one weekly note (plan section 12): paste it into your own notes and finish the two questions at the bottom. */
export function weeklyNoteText(m: Metrics, todayIso: string): string {
  const lines = [
    `StudoJob weekly note, ${formatDay(todayIso)}`,
    "Read the direction over about 3 weeks, not one day. Under 100 students a number moves by chance.",
    "",
  ];
  for (const d of METRICS) {
    const v = m[d.id].value;
    const shown = v === null ? "not measured yet" : `${formatValue(d.unit, v)}${UNIT_TEXT[d.unit] && d.unit !== "percent" ? " " + UNIT_TEXT[d.unit] : ""}`;
    lines.push(`${d.number}. ${d.title}: ${shown} (goal: ${d.goalText}) - ${ASSESSMENT_TEXT[assess(d, v)]}`);
    const detail = detailOf(m, d.id);
    if (detail) lines.push(`   ${detail}`);
  }
  const waitingListings = m.m6.waiting_now === 0 ? "no listings" : `${plural(m.m6.waiting_now, "listing", "listings")}${m.m6.oldest_waiting_hours !== null ? ` (oldest ${m.m6.oldest_waiting_hours.toFixed(1)} hours)` : ""}`;
  const waitingCompanies = m.companies_waiting.count === 0 ? "no company verifications" : `${plural(m.companies_waiting.count, "company verification", "company verifications")}${m.companies_waiting.oldest_days !== null ? ` (oldest ${m.companies_waiting.oldest_days.toFixed(1)} days)` : ""}`;
  lines.push("", `Waiting for a moderator now: ${waitingListings}, ${waitingCompanies}.`, "", "What we learned this week:", "", "What we change next week:", "");
  return lines.join("\n");
}
