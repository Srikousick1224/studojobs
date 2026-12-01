import "server-only";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { listPublicJobsByIds } from "@/lib/stage-e/job-queries";
import type { JobListItem } from "@/lib/stage-e/job-view";

/** Listings featured right now (migration 025), newest feature first, at most 3. Empty when 025 is missing. */
export async function listFeaturedJobs(): Promise<JobListItem[]> {
  const supabase = createPublicClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("job_features").select("job_id, featured_until").order("featured_until", { ascending: false }).limit(3);
  if (error || !data?.length) return [];
  return listPublicJobsByIds(data.map((r) => String(r.job_id)));
}

export interface FeatureRow { jobId: string; title: string; until: string; note: string | null; active: boolean }

/** Admin view: every feature with its private note, plus the published listings that could be featured. */
export async function getFeaturedAdmin(): Promise<{ ready: boolean; rows: FeatureRow[]; candidates: { id: string; title: string }[] } | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "admin") return null;
  const supabase = await createClient();
  const [features, jobs] = await Promise.all([
    supabase.rpc("admin_featured_jobs"),
    supabase.from("jobs").select("id, title, companies(name)").eq("status", "published").order("published_at", { ascending: false }).limit(200),
  ]);
  if (features.error) return { ready: false, rows: [], candidates: [] };
  const rows = (Array.isArray(features.data) ? features.data : []).map((r: Record<string, unknown>) => ({ jobId: String(r.job_id), title: String(r.title), until: String(r.featured_until), note: (r.note as string | null) ?? null, active: !!r.active }));
  const candidates = (jobs.data ?? []).map((j) => {
    const c = (Array.isArray(j.companies) ? j.companies[0] : j.companies) as { name?: string } | null;
    return { id: String(j.id), title: `${j.title}${c?.name ? ` — ${c.name}` : ""}` };
  });
  return { ready: true, rows, candidates };
}
