"use server";

import { z } from "zod";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { sharedRateLimit } from "@/lib/security/shared-rate-limit";
import { listPublicJobsByIds } from "@/lib/stage-e/job-queries";
import { studyStage } from "@/lib/match/match-core";
import { AI_DAILY_LIMIT, AI_LABEL, AI_MESSAGES, AI_MODEL, buildAiInput } from "./core";
import { aiConfigured, explainWithClaude } from "./claude";

export type ExplainResult = { ok: true; text: string; label: string } | { ok: false; message: string; needConsent?: boolean };

async function student() {
  const v = await getViewer();
  return v && v.role === "student" && !v.isSuspended && v.onboarded ? v : null;
}

/** No page refresh after these two: the button updates itself, and a refresh would close the open "Why this match?" box. */
export async function giveAiConsentAction(): Promise<{ ok: boolean; message: string }> {
  const v = await student();
  if (!v) return { ok: false, message: "Please sign in with a student account." };
  const supabase = await createClient();
  const { error } = await supabase.from("ai_consents").upsert({ student_id: v.id }, { onConflict: "student_id", ignoreDuplicates: true });
  return error ? { ok: false, message: "Could not save your choice. Please try again." } : { ok: true, message: "AI explanations are on. You can turn them off at any time." };
}

export async function withdrawAiConsentAction(): Promise<{ ok: boolean; message: string }> {
  const v = await student();
  if (!v) return { ok: false, message: "Please sign in with a student account." };
  const supabase = await createClient();
  const { error } = await supabase.from("ai_consents").delete().eq("student_id", v.id);
  return error ? { ok: false, message: "Could not save your choice. Please try again." } : { ok: true, message: "AI explanations are off. Nothing more is sent." };
}

/**
 * Order matters: signed-in student → AI switched on → consent → daily limit → minimal input → Claude → LOG → show.
 * If the log cannot be written, the answer is not shown (plan rule: every AI answer is logged).
 */
export async function explainMatchAction(payload: unknown): Promise<ExplainResult> {
  const v = await student();
  if (!v) return { ok: false, message: "Please sign in with a student account." };
  const p = z.object({ jobId: z.uuid() }).safeParse(payload);
  if (!p.success) return { ok: false, message: AI_MESSAGES.notFound };
  if (!aiConfigured()) return { ok: false, message: AI_MESSAGES.off };
  const supabase = await createClient();
  const { data: consent, error: consentError } = await supabase.from("ai_consents").select("student_id").eq("student_id", v.id).maybeSingle();
  if (consentError) return { ok: false, message: AI_MESSAGES.off };
  if (!consent) return { ok: false, message: AI_MESSAGES.consent, needConsent: true };
  const limit = await sharedRateLimit("ai-explain", AI_DAILY_LIMIT, 24 * 60 * 60 * 1000, v.id);
  if (!limit.ok) return { ok: false, message: AI_MESSAGES.limit };

  const [job] = await listPublicJobsByIds([p.data.jobId]);
  if (!job) return { ok: false, message: AI_MESSAGES.notFound };
  const [jobSkills, mySkills, profile] = await Promise.all([
    supabase.from("job_skills").select("skills(name)").eq("job_id", job.id).limit(30),
    supabase.from("student_skills").select("skills(name)").eq("student_id", v.id).limit(30),
    supabase.from("student_profiles").select("location, graduation_year").eq("profile_id", v.id).maybeSingle(),
  ]);
  const names = (rows: { skills: unknown }[] | null) => (rows ?? []).flatMap((r) => {
    const rel = r.skills as { name?: string } | { name?: string }[] | null;
    const n = Array.isArray(rel) ? rel[0]?.name : rel?.name;
    return n ? [n] : [];
  });
  const input = buildAiInput(
    { title: job.title, summary: job.summary, skills: names(jobSkills.data), location: job.location, workMode: job.workMode, type: job.type, level: job.level },
    { skills: names(mySkills.data), city: profile.data?.location ?? null, stage: studyStage(profile.data?.graduation_year ?? null, new Date().getFullYear()) },
  );

  const result = await explainWithClaude(input);
  const { error: logError } = await supabase.rpc("log_ai_use", { p_job: job.id, p_model: AI_MODEL, p_input: input, p_output: result.text || null, p_outcome: result.outcome });
  if (logError) return { ok: false, message: logError.code === "P0001" ? AI_MESSAGES.limit : AI_MESSAGES.notLogged };
  if (result.outcome === "refused") return { ok: false, message: AI_MESSAGES.refused };
  if (result.outcome !== "ok") return { ok: false, message: AI_MESSAGES.error };
  return { ok: true, text: result.text, label: AI_LABEL };
}
