import "server-only";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { draftFromProfile, readDraft, type ResumeDraft } from "./core";

export interface ResumeBuilderData {
  draft: ResumeDraft;
  /** "saved" = loaded from the database; "profile" = a fresh draft made from the profile */
  source: "saved" | "profile";
  /** false until migration 019 is applied: the builder and printing work, only saving is off */
  canSave: boolean;
  updatedAt: string | null;
}

export async function getResumeBuilderData(): Promise<ResumeBuilderData | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "student") return null;
  const supabase = await createClient();
  const [saved, profile, student, skills] = await Promise.all([
    supabase.from("resume_drafts").select("data, updated_at").eq("student_id", viewer.id).maybeSingle(),
    supabase.from("profiles").select("full_name, phone").eq("id", viewer.id).maybeSingle(),
    supabase.from("student_profiles").select("headline, bio, college, degree, graduation_year, location").eq("profile_id", viewer.id).maybeSingle(),
    supabase.from("student_skills").select("skills(name)").eq("student_id", viewer.id).limit(30),
  ]);
  const missing = !!saved.error && (saved.error.code === "42P01" || saved.error.code === "PGRST205");
  if (saved.data) return { draft: readDraft(saved.data.data), source: "saved", canSave: true, updatedAt: String(saved.data.updated_at) };
  const s = student.data;
  const skillNames = (skills.data ?? []).flatMap((r) => {
    const rel = r.skills as unknown as { name?: string } | { name?: string }[] | null;
    const n = Array.isArray(rel) ? rel[0]?.name : rel?.name;
    return n ? [n] : [];
  });
  const draft = draftFromProfile({
    fullName: profile.data?.full_name ?? viewer.fullName,
    email: viewer.email,
    phone: profile.data?.phone ?? null,
    headline: s?.headline ?? null,
    bio: s?.bio ?? null,
    college: s?.college ?? null,
    degree: s?.degree ?? null,
    graduationYear: s?.graduation_year ?? null,
    location: s?.location ?? null,
    skills: skillNames,
  });
  return { draft, source: "profile", canSave: !missing && !saved.error, updatedAt: null };
}
