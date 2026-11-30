import "server-only";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { listUpcomingInterviews } from "@/lib/stage-e/interview-queries";
import { cleanTicks, trackFor, type InterviewMode, type Track } from "./core";

export interface PrepInterview { id: string; jobTitle: string; companyName: string; scheduledAt: string; mode: InterviewMode; track: Track; ticks: string[] }
export interface PrepData { interviews: PrepInterview[]; answers: Record<string, string>; canSave: boolean }

/** The student's upcoming interviews (RLS: only their own) and their saved prep notes. */
export async function getPrepData(): Promise<PrepData | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "student") return null;
  const supabase = await createClient();
  const [byApp, notes] = await Promise.all([
    listUpcomingInterviews(),
    supabase.from("interview_prep").select("key, data").eq("student_id", viewer.id).limit(200),
  ]);
  const canSave = !notes.error;
  const saved = new Map((notes.data ?? []).map((n) => [String(n.key), n.data as Record<string, unknown>] as const));
  const answers: Record<string, string> = {};
  for (const [k, v] of saved) if (k.startsWith("answer:") && typeof v?.text === "string") answers[k.slice(7)] = v.text;

  const appIds = [...byApp.keys()];
  const jobs = new Map<string, { title: string; company: string; category: string | null }>();
  if (appIds.length > 0) {
    const { data } = await supabase.from("applications").select("id, jobs(title, companies(name), job_categories(name))").in("id", appIds).eq("student_id", viewer.id);
    for (const a of data ?? []) {
      const j = (Array.isArray(a.jobs) ? a.jobs[0] : a.jobs) as { title?: string; companies?: { name?: string } | { name?: string }[]; job_categories?: { name?: string } | { name?: string }[] } | null;
      const c = Array.isArray(j?.companies) ? j?.companies[0] : j?.companies;
      const cat = Array.isArray(j?.job_categories) ? j?.job_categories[0] : j?.job_categories;
      jobs.set(String(a.id), { title: j?.title ?? "Interview", company: c?.name ?? "", category: cat?.name ?? null });
    }
  }
  const interviews: PrepInterview[] = [];
  for (const [appId, list] of byApp) {
    const j = jobs.get(appId);
    if (!j) continue; // not this student's application
    for (const i of list) {
      interviews.push({ id: i.id, jobTitle: j.title, companyName: j.company, scheduledAt: i.scheduledAt, mode: i.mode, track: trackFor(j.title, j.category), ticks: cleanTicks(i.mode, saved.get(`checklist:${i.id}`)?.ticks) });
    }
  }
  interviews.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  return { interviews, answers, canSave };
}
