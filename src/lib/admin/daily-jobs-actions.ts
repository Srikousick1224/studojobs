"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/stage-e/result";

/** "Run now" on /admin. The database checks again that the caller is an admin and always uses the real time. */
export async function runDailyJobsAction(): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "admin" || viewer.isSuspended) return { ok: false, message: "Admins only." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_run_daily_jobs");
  if (error) return { ok: false, message: error.code === "PGRST202" || error.code === "42883" ? "Daily jobs are not switched on yet (migration 023)." : "Could not run the daily jobs." };
  const r = (data ?? {}) as { closed?: number; reminders?: number };
  revalidatePath("/admin");
  return { ok: true, message: `Done: ${r.closed ?? 0} listings closed, ${r.reminders ?? 0} reminders sent.` };
}
