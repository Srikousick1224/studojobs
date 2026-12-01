import "server-only";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { listPublicJobsByIds, searchPublicJobs } from "@/lib/stage-e/job-queries";
import { APPLICATION_STATUSES } from "@/lib/stage-e/status";
import type { JobListItem } from "@/lib/stage-e/job-view";
import { readSettings, type StudentSettings } from "@/lib/settings/schema";
import { rankMatches, type MatchJob, type MatchResult } from "@/lib/match/match-core";

export interface ChecklistItem {
  key: string;
  label: string;
  done: boolean;
}
export interface StudentOverview {
  fullName: string;
  applications: number;
  interviews: number;
  saved: number;
  skills: string[];
  recommended: JobListItem[];
  /** Why each recommended listing was picked (same order as `recommended`), only when recommendedBy = "skills" */
  matches: MatchResult[];
  /** "skills" = matched on the student's skills; "latest" = no skills yet, so newest listings */
  recommendedBy: "skills" | "latest";
  checklist: ChecklistItem[];
  /** Applications by status, only statuses that have at least one. */
  pipeline: { status: string; count: number }[];
}

/** Everything the student dashboard shows, from real rows only (RLS limits each query to this student). */
export async function getStudentOverview(): Promise<StudentOverview | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "student") return null;
  const supabase = await createClient();

  const [apps, interviews, saved, profile, skillRows, resumes, statusRows, settingsRow] = await Promise.all([
    supabase.from("applications").select("id", { count: "exact", head: true }).eq("student_id", viewer.id),
    supabase.from("applications").select("id", { count: "exact", head: true }).eq("student_id", viewer.id).eq("status", "interview_scheduled"),
    supabase.from("saved_jobs").select("job_id", { count: "exact", head: true }).eq("student_id", viewer.id),
    supabase.from("student_profiles").select("headline, college, degree, graduation_year, location, preferred_locations").eq("profile_id", viewer.id).maybeSingle(),
    supabase.from("student_skills").select("skill_id, skills(name)").eq("student_id", viewer.id).limit(50),
    supabase.from("resumes").select("id", { count: "exact", head: true }).eq("student_id", viewer.id),
    supabase.from("applications").select("status").eq("student_id", viewer.id).limit(1000),
    supabase.from("user_settings").select("data").eq("user_id", viewer.id).maybeSingle(),
  ]);

  const skillIds: number[] = [];
  const skills: string[] = [];
  for (const r of skillRows.data ?? []) {
    skillIds.push(Number(r.skill_id));
    const rel = r.skills as unknown as { name?: string } | { name?: string }[] | null;
    const name = Array.isArray(rel) ? rel[0]?.name : rel?.name;
    if (name) skills.push(name);
  }

  let recommended: JobListItem[] = [];
  let matches: MatchResult[] = [];
  let recommendedBy: StudentOverview["recommendedBy"] = "latest";
  if (skillIds.length > 0) {
    const { data } = await supabase.from("job_skills").select("job_id").in("skill_id", skillIds).limit(500);
    const overlap = new Map<string, number>();
    for (const r of data ?? []) overlap.set(String(r.job_id), (overlap.get(String(r.job_id)) ?? 0) + 1);
    const candidates = [...overlap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([id]) => id);
    const jobs = await listPublicJobsByIds(candidates);
    if (jobs.length > 0) {
      const { data: js } = await supabase.from("job_skills").select("job_id, skills(name)").in("job_id", jobs.map((j) => j.id)).limit(1000);
      const skillsOf = new Map<string, string[]>();
      for (const r of js ?? []) {
        const rel = r.skills as unknown as { name?: string } | { name?: string }[] | null;
        const name = Array.isArray(rel) ? rel[0]?.name : rel?.name;
        if (name) skillsOf.set(String(r.job_id), [...(skillsOf.get(String(r.job_id)) ?? []), name]);
      }
      const prefs = settingsRow.error || !settingsRow.data ? null : readSettings<StudentSettings>("student", settingsRow.data.data).prefs;
      const p0 = profile.data as { location?: string | null; preferred_locations?: string[] | null; graduation_year?: number | null } | null;
      const matchJobs: MatchJob[] = jobs.map((j) => ({ id: j.id, skills: skillsOf.get(j.id) ?? [], location: j.location, type: j.type, employment: j.employment, workMode: j.workMode, level: j.level, publishedAt: j.publishedAt }));
      matches = rankMatches(
        { skills, location: p0?.location ?? null, preferredLocations: p0?.preferred_locations ?? [], graduationYear: p0?.graduation_year ?? null, prefs },
        matchJobs,
        new Date().getFullYear(),
      );
      const byId = new Map(jobs.map((j) => [j.id, j] as const));
      recommended = matches.flatMap((m) => (byId.has(m.jobId) ? [byId.get(m.jobId)!] : []));
      if (recommended.length > 0) recommendedBy = "skills";
    }
  }
  if (recommended.length === 0) recommended = (await searchPublicJobs({ page: 1 })).rows.slice(0, 4);

  const p = profile.data;
  const checklist: ChecklistItem[] = [
    { key: "account", label: "Create your account", done: true },
    { key: "education", label: "Add your education", done: !!(p?.college && p?.degree) },
    { key: "skills", label: "Add at least 5 skills", done: skillIds.length >= 5 },
    { key: "resume", label: "Upload your resume", done: (resumes.count ?? 0) > 0 },
  ];

  const byStatus = new Map<string, number>();
  for (const r of statusRows.data ?? []) byStatus.set(String(r.status), (byStatus.get(String(r.status)) ?? 0) + 1);
  const pipeline = APPLICATION_STATUSES.filter((st) => byStatus.has(st)).map((status) => ({ status, count: byStatus.get(status) ?? 0 }));

  return { fullName: viewer.fullName, pipeline, applications: apps.count ?? 0, interviews: interviews.count ?? 0, saved: saved.count ?? 0, skills, recommended, matches, recommendedBy, checklist };
}
