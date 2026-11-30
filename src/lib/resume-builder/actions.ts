"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/stage-e/result";
import { draftBytes, MAX_DRAFT_BYTES, resumeDraft, tidyDraft } from "./core";

/** Saves the student's draft. Identity comes from the session; RLS also limits the row to its owner. */
export async function saveResumeDraftAction(payload: unknown): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer || viewer.isSuspended || !viewer.onboarded || viewer.role !== "student") return { ok: false, message: "Please sign in with a student account." };
  const parsed = resumeDraft.safeParse(payload);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Some fields are not valid." };
  const draft = tidyDraft(parsed.data);
  if (draftBytes(draft) > MAX_DRAFT_BYTES - 1024) return { ok: false, message: "This résumé is too long to save. Shorten some bullets." };
  const supabase = await createClient();
  const { error } = await supabase.from("resume_drafts").upsert({ student_id: viewer.id, data: draft }, { onConflict: "student_id" });
  if (error) {
    const missing = error.code === "42P01" || error.code === "PGRST205";
    return { ok: false, message: missing ? "Saving is not switched on yet. You can still print or save as PDF." : "Could not save. Please try again." };
  }
  revalidatePath("/student/resume");
  return { ok: true, message: "Draft saved." };
}

export async function deleteResumeDraftAction(): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "student") return { ok: false, message: "Please sign in with a student account." };
  const supabase = await createClient();
  const { error } = await supabase.from("resume_drafts").delete().eq("student_id", viewer.id);
  if (error) return { ok: false, message: "Could not delete the draft. Please try again." };
  revalidatePath("/student/resume");
  return { ok: true, message: "Draft deleted. The builder now starts again from your profile." };
}
