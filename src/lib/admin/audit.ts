import "server-only";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { isMissingFunction } from "./metrics";
import { PAGE_SIZE, pageCursor, parseEvents, type AuditEvent } from "./audit-core";

export type AuditResult =
  | { status: "ok"; events: AuditEvent[]; skipped: number; next: number | null }
  | { status: "not_installed" }
  | { status: "error"; message: string };

/**
 * One page of the admin audit log, newest first (migration 016). The database function refuses anyone who is not an admin,
 * and the log holds no personal data (only ids, column names and a few status values), so this page cannot leak any.
 */
export async function loadAuditEvents(before: number | null): Promise<AuditResult> {
  await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_audit_events", before === null ? { p_limit: PAGE_SIZE } : { p_limit: PAGE_SIZE, p_before: before });
  if (error) {
    if (isMissingFunction(error)) return { status: "not_installed" };
    return { status: "error", message: "The audit log could not be read from the database. Try again in a minute." };
  }
  const { events, skipped, count, oldestId } = parseEvents(data);
  return { status: "ok", events, skipped, next: pageCursor(count, oldestId) };
}
