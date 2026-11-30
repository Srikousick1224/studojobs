import "server-only";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

export interface DailyRun { ranAt: string; byAdmin: boolean; closed: number; reminders: number; pruned: number }

/** Last runs of the daily jobs (migration 023). ready=false when the migration is not applied. Admins only. */
export async function listDailyRuns(): Promise<{ ready: boolean; runs: DailyRun[] }> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "admin") return { ready: false, runs: [] };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_daily_job_runs");
  if (error) return { ready: false, runs: [] };
  return {
    ready: true,
    runs: (Array.isArray(data) ? data : []).map((r: Record<string, unknown>) => ({ ranAt: String(r.ran_at), byAdmin: !!r.by_admin, closed: Number(r.closed), reminders: Number(r.reminders), pruned: Number(r.pruned) })),
  };
}
