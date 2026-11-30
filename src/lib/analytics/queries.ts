import "server-only";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { myCompanyIds } from "@/lib/stage-e/job-queries";
import { dailySeries, istDay, listingStats, summary, tips, type AApp, type AResponse, type AView } from "./core";

const missing = (e: { code?: string } | null) => !!e && ["42P01", "PGRST205", "PGRST202", "42883"].includes(e.code ?? "");

/** Analytics for the signed-in employer's OWN listings. Never reads who applied (counts only). */
export async function getEmployerAnalytics() {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "employer") return null;
  const supabase = await createClient();
  const companyIds = await myCompanyIds(supabase);
  const now = Date.now();
  if (companyIds.length === 0) return { ready: true, empty: true as const };
  const { data: jobRows } = await supabase.from("jobs").select("id, title, status").in("company_id", companyIds).order("created_at", { ascending: false }).limit(100);
  const jobs = (jobRows ?? []).map((j) => ({ id: String(j.id), title: String(j.title), status: String(j.status) }));
  const ids = jobs.map((j) => j.id);
  if (ids.length === 0) return { ready: true, empty: true as const };
  const [appRes, viewRes, respRes] = await Promise.all([
    supabase.from("applications").select("job_id, status, applied_at").in("job_id", ids).limit(5000),
    supabase.from("job_view_days").select("job_id, day, views").in("job_id", ids).gte("day", istDay(now - 30 * 86_400_000)).limit(5000),
    supabase.rpc("my_listing_response_times"),
  ]);
  const apps: AApp[] = (appRes.data ?? []).map((a) => ({ jobId: String(a.job_id), status: String(a.status), appliedAt: String(a.applied_at) }));
  const views: AView[] | null = viewRes.error ? null : (viewRes.data ?? []).map((v) => ({ jobId: String(v.job_id), day: String(v.day), views: Number(v.views) }));
  const rows = Array.isArray(respRes.data) ? (respRes.data as Record<string, unknown>[]) : [];
  const responses: AResponse[] | null = respRes.error ? null : rows.map((r) => ({ jobId: String(r.job_id), applications: Number(r.applications), answered: Number(r.answered), medianHours: r.median_hours === null ? null : Number(r.median_hours) }));
  const stats = listingStats(jobs, apps, views, responses, now);
  return {
    ready: !missing(viewRes.error) && !missing(respRes.error),
    empty: false as const,
    stats,
    summary: summary(stats, apps),
    series: dailySeries(apps, views, now),
    tips: tips(stats),
  };
}
