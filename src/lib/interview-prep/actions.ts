"use server";

import { z } from "zod";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/stage-e/result";
import { cleanTicks, isBankQuestion, tidyAnswer } from "./core";
import { INTERVIEW_MODES } from "@/lib/stage-e/interview-schema";

const NOT_READY = "Saving is not switched on yet. Your practice still works on this page.";

async function student() {
  const viewer = await getViewer();
  return viewer && !viewer.isSuspended && viewer.onboarded && viewer.role === "student" ? viewer : null;
}

/** Saves a practice answer, only for questions in our bank. An empty answer deletes the saved one. */
export async function saveAnswerAction(payload: unknown): Promise<ActionResult> {
  const viewer = await student();
  if (!viewer) return { ok: false, message: "Please sign in with a student account." };
  const p = z.object({ questionId: z.string(), text: z.string().max(6000) }).safeParse(payload);
  if (!p.success || !isBankQuestion(p.data.questionId)) return { ok: false, message: "That question was not found." };
  const text = tidyAnswer(p.data.text);
  const supabase = await createClient();
  const key = `answer:${p.data.questionId}`;
  const { error } = text
    ? await supabase.from("interview_prep").upsert({ student_id: viewer.id, key, data: { text } }, { onConflict: "student_id,key" })
    : await supabase.from("interview_prep").delete().eq("student_id", viewer.id).eq("key", key);
  if (error) return { ok: false, message: error.code === "42P01" || error.code === "PGRST205" ? NOT_READY : error.code === "P0001" ? "You have saved the most answers allowed. Clear an old one first." : "Could not save. Please try again." };
  return { ok: true, message: text ? "Answer saved." : "Answer cleared." };
}

/** Saves checklist ticks, only for an interview this student can see (RLS on interviews decides). */
export async function saveTicksAction(payload: unknown): Promise<ActionResult> {
  const viewer = await student();
  if (!viewer) return { ok: false, message: "Please sign in with a student account." };
  const p = z.object({ interviewId: z.uuid(), ticks: z.array(z.string().max(20)).max(20) }).safeParse(payload);
  if (!p.success) return { ok: false, message: "That interview was not found." };
  const supabase = await createClient();
  const { data: iv } = await supabase.from("interviews").select("id, mode").eq("id", p.data.interviewId).maybeSingle();
  const mode = z.enum(INTERVIEW_MODES).safeParse(iv?.mode);
  if (!iv || !mode.success) return { ok: false, message: "That interview was not found." };
  const { error } = await supabase.from("interview_prep").upsert({ student_id: viewer.id, key: `checklist:${iv.id}`, data: { ticks: cleanTicks(mode.data, p.data.ticks) } }, { onConflict: "student_id,key" });
  if (error) return { ok: false, message: error.code === "42P01" || error.code === "PGRST205" ? NOT_READY : "Could not save. Please try again." };
  return { ok: true, message: "Saved." };
}
