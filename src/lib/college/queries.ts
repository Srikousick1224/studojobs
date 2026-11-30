import "server-only";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { readSummary, type CollegeSummary } from "./core";

export interface College { id: string; name: string; city: string }
const missing = (e: { code?: string } | null) => !!e && ["42P01", "PGRST205", "PGRST202", "42883"].includes(e.code ?? "");

export async function listColleges(): Promise<{ ready: boolean; colleges: College[] }> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("colleges").select("id, name, city").order("name").limit(500);
  if (error) return { ready: !missing(error), colleges: [] };
  return { ready: true, colleges: (data ?? []).map((c) => ({ id: String(c.id), name: String(c.name), city: String(c.city) })) };
}

/** The signed-in student's sharing choice (null = not sharing). */
export async function getMyConsent(): Promise<{ collegeId: string; shareName: boolean } | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "student") return null;
  const supabase = await createClient();
  const { data } = await supabase.from("college_consents").select("college_id, share_name").eq("student_id", viewer.id).maybeSingle();
  return data ? { collegeId: String(data.college_id), shareName: !!data.share_name } : null;
}

export interface NamedStudent { name: string; year: number | null; applications: number; interviews: number; selected: number; lastApplied: string | null }
export interface StaffView { college: College; summary: CollegeSummary; named: NamedStudent[] }

/** Dashboards for every college the signed-in person is placement staff of. The database functions decide; counts only. */
export async function getMyCollegeDashboards(): Promise<{ signedIn: boolean; ready: boolean; views: StaffView[] }> {
  const viewer = await getViewer();
  if (!viewer) return { signedIn: false, ready: true, views: [] };
  const supabase = await createClient();
  const { data: staff, error } = await supabase.from("college_staff").select("college_id, colleges(id, name, city)").eq("user_id", viewer.id);
  if (error) return { signedIn: true, ready: !missing(error), views: [] };
  const views = await Promise.all((staff ?? []).map(async (s) => {
    const c = (Array.isArray(s.colleges) ? s.colleges[0] : s.colleges) as { id: string; name: string; city: string };
    const [sum, named] = await Promise.all([
      supabase.rpc("college_summary", { p_college: s.college_id }),
      supabase.rpc("college_named_students", { p_college: s.college_id }),
    ]);
    return {
      college: { id: String(c.id), name: String(c.name), city: String(c.city) },
      summary: readSummary(sum.data),
      named: (Array.isArray(named.data) ? named.data : []).map((r: Record<string, unknown>) => ({
        name: String(r.full_name), year: r.graduation_year == null ? null : Number(r.graduation_year),
        applications: Number(r.applications), interviews: Number(r.interviews), selected: Number(r.selected), lastApplied: (r.last_applied as string | null) ?? null,
      })),
    };
  }));
  return { signedIn: true, ready: true, views };
}

export interface AdminCollege extends College { staff: { userId: string; name: string }[] }

export async function getCollegesAdmin(): Promise<{ ready: boolean; colleges: AdminCollege[] } | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "admin") return null;
  const supabase = await createClient();
  const [cols, staff] = await Promise.all([
    supabase.from("colleges").select("id, name, city").order("name"),
    supabase.from("college_staff").select("college_id, user_id"),
  ]);
  if (cols.error) return { ready: !missing(cols.error), colleges: [] };
  const ids = [...new Set((staff.data ?? []).map((s) => String(s.user_id)))];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data } = await supabase.from("profiles").select("id, full_name").in("id", ids);
    for (const p of data ?? []) names.set(String(p.id), String(p.full_name || "Officer"));
  }
  const byCollege = new Map<string, { userId: string; name: string }[]>();
  for (const s of staff.data ?? []) byCollege.set(String(s.college_id), [...(byCollege.get(String(s.college_id)) ?? []), { userId: String(s.user_id), name: names.get(String(s.user_id)) ?? "Officer" }]);
  return { ready: true, colleges: (cols.data ?? []).map((c) => ({ id: String(c.id), name: String(c.name), city: String(c.city), staff: byCollege.get(String(c.id)) ?? [] })) };
}
