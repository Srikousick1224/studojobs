/** Employer analytics (Group 2 item 9). Pure maths on the employer's own rows: counts only, no student names. */

export interface AJob { id: string; title: string; status: string }
export interface AApp { jobId: string; status: string; appliedAt: string }
export interface AView { jobId: string; day: string; views: number }
export interface AResponse { jobId: string; applications: number; answered: number; medianHours: number | null }

export interface ListingStats {
  id: string; title: string; status: string;
  views30: number | null; applications: number; conversion: number | null;
  answeredPct: number | null; medianHours: number | null; waiting7: number;
}

const DAY = 86_400_000;
/** India date "YYYY-MM-DD" of a moment. */
export const istDay = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);
const pct = (a: number, b: number) => (b > 0 ? Math.round((1000 * a) / b) / 10 : null);

/** views === null means migration 021 is not applied: views are "unknown", never shown as 0. */
export function listingStats(jobs: AJob[], apps: AApp[], views: AView[] | null, responses: AResponse[] | null, now: number): ListingStats[] {
  const since = istDay(now - 29 * DAY);
  return jobs.map((j) => {
    const mine = apps.filter((a) => a.jobId === j.id);
    const v = views === null ? null : views.filter((x) => x.jobId === j.id && x.day >= since).reduce((n, x) => n + x.views, 0);
    const r = responses?.find((x) => x.jobId === j.id) ?? null;
    const waiting7 = mine.filter((a) => a.status === "applied" && now - Date.parse(a.appliedAt) >= 7 * DAY).length;
    return {
      id: j.id, title: j.title, status: j.status,
      views30: v,
      applications: mine.length,
      conversion: v === null ? null : pct(mine.length, v),
      answeredPct: r ? pct(r.answered, r.applications) : null,
      medianHours: r?.medianHours ?? null,
      waiting7,
    };
  });
}

export interface Summary { listings: number; views30: number | null; applications: number; conversion: number | null; waiting7: number; funnel: { status: string; count: number }[] }

const FUNNEL = ["applied", "under_review", "shortlisted", "interview_scheduled", "selected", "rejected", "withdrawn"];
export function summary(stats: ListingStats[], apps: AApp[]): Summary {
  const known = stats.every((s) => s.views30 !== null);
  const views30 = known ? stats.reduce((n, s) => n + (s.views30 ?? 0), 0) : null;
  const applications = stats.reduce((n, s) => n + s.applications, 0);
  const ids = new Set(stats.map((s) => s.id));
  const mine = apps.filter((a) => ids.has(a.jobId));
  return {
    listings: stats.length, views30, applications,
    conversion: views30 === null ? null : pct(applications, views30),
    waiting7: stats.reduce((n, s) => n + s.waiting7, 0),
    funnel: FUNNEL.map((status) => ({ status, count: mine.filter((a) => a.status === status).length })).filter((f) => f.count > 0),
  };
}

/** The last 14 India days, oldest first, with views (null when unknown) and applications per day. */
export function dailySeries(apps: AApp[], views: AView[] | null, now: number, days = 14): { day: string; views: number | null; applications: number }[] {
  return Array.from({ length: days }, (_, i) => {
    const day = istDay(now - (days - 1 - i) * DAY);
    return {
      day,
      views: views === null ? null : views.filter((v) => v.day === day).reduce((n, v) => n + v.views, 0),
      applications: apps.filter((a) => istDay(Date.parse(a.appliedAt)) === day).length,
    };
  });
}

/** Simple tips (rules, not AI). */
export function tips(s: ListingStats[]): string[] {
  const out: string[] = [];
  const waiting = s.reduce((n, x) => n + x.waiting7, 0);
  if (waiting > 0) out.push(`${waiting} ${waiting === 1 ? "student has" : "students have"} waited 7+ days for an answer. A quick “under review” helps them.`);
  for (const x of s) {
    if (x.status !== "published") continue;
    if (x.views30 !== null && x.views30 >= 50 && x.conversion !== null && x.conversion < 2) out.push(`“${x.title}” gets views but few applications. Check that the pay and duties are clear.`);
    if (x.views30 !== null && x.views30 < 10) out.push(`“${x.title}” has few views. A clearer title and the right skills help students find it.`);
    if (x.medianHours !== null && x.medianHours > 72) out.push(`On “${x.title}” students wait about ${Math.round(x.medianHours / 24)} days for a first answer. Aim for under 3 days.`);
  }
  return out.slice(0, 5);
}

export const hoursText = (h: number | null) => (h === null ? "—" : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`);

/** Very simple bot check for view counting (search engines, link previews). */
export const looksLikeBot = (ua: string | null) => !ua || /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|curl|wget|python|headless/i.test(ua);
