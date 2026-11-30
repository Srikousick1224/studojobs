"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/stage-e/result";
import { isMissingFunction } from "./metrics";

const input = z.object({ note: z.string().trim().max(2000, "Keep the note under 2000 characters.").optional() });

/** Save today's numbers (one row per day; saving again the same day replaces them). The database checks that the caller is an admin. */
export async function saveMetricSnapshotAction(payload: unknown): Promise<ActionResult> {
  await requireRole("admin");
  const parsed = input.safeParse(payload);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the note and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_metric_snapshot", { p_note: parsed.data.note ? parsed.data.note : null });
  if (error) {
    return { ok: false, message: isMissingFunction(error) ? "Saving needs database update 014 first." : "We could not save the numbers. Please try again." };
  }
  revalidatePath("/admin/metrics");
  return { ok: true, message: "This week's numbers are saved." };
}
