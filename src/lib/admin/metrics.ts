import "server-only";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { metricsSchema, parseHistory, type Metrics, type SavedWeek } from "./metrics-core";

export type MetricsResult =
  | { status: "ok"; metrics: Metrics; weeks: SavedWeek[] }
  | { status: "not_installed" }
  | { status: "error"; message: string };

/** The database function does not exist yet (migration 014 not applied): PostgREST says PGRST202, Postgres says 42883. */
export const isMissingFunction = (e: { code?: string; message?: string }) =>
  e.code === "PGRST202" || e.code === "42883" || /could not find the function|function .* does not exist/i.test(e.message ?? "");

/**
 * The seven weekly numbers for admins. They are computed inside the database (public.admin_metrics, migration 014), which refuses
 * anyone who is not an admin, and they hold counts and averages only. The result is checked against a strict schema: if the database
 * ever sends a different shape the page says so instead of showing wrong numbers.
 */
export async function loadAdminMetrics(): Promise<MetricsResult> {
  await requireRole("admin");
  const supabase = await createClient();
  const current = await supabase.rpc("admin_metrics");
  if (current.error) {
    if (isMissingFunction(current.error)) return { status: "not_installed" };
    return { status: "error", message: "The numbers could not be read from the database. Try again in a minute." };
  }
  const parsed = metricsSchema.safeParse(current.data);
  if (!parsed.success) return { status: "error", message: "The database sent numbers in a shape this page does not know, so none are shown. Check that the app and migration 014 are the same version." };
  const history = await supabase.rpc("admin_metric_history", { p_limit: 8 });
  return { status: "ok", metrics: parsed.data, weeks: history.error ? [] : parseHistory(history.data) };
}
