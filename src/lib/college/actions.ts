"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

const studentBack = (c: string) => `/student/settings?college=${c}#college`;
const adminBack = (c: string) => `/admin/colleges?msg=${c}`;

/** A student chooses to share progress (counts; the name only if ticked). The database checks it is their own row. */
export async function shareWithCollegeAction(form: FormData) {
  const v = await getViewer();
  if (!v || v.role !== "student" || v.isSuspended) redirect("/login?next=/student/settings");
  const p = z.object({ collegeId: z.uuid(), shareName: z.boolean() }).safeParse({ collegeId: form.get("collegeId"), shareName: form.get("shareName") === "on" });
  if (!p.success) redirect(studentBack("invalid"));
  const supabase = await createClient();
  const { error } = await supabase.from("college_consents").upsert({ student_id: v.id, college_id: p.data.collegeId, share_name: p.data.shareName }, { onConflict: "student_id" });
  revalidatePath("/student/settings");
  redirect(studentBack(error ? "failed" : "shared"));
}

export async function stopSharingAction() {
  const v = await getViewer();
  if (!v || v.role !== "student") redirect("/login?next=/student/settings");
  const supabase = await createClient();
  const { error } = await supabase.from("college_consents").delete().eq("student_id", v.id);
  revalidatePath("/student/settings");
  redirect(studentBack(error ? "failed" : "stopped"));
}

async function admin() {
  const v = await getViewer();
  if (!v || v.role !== "admin" || v.isSuspended) redirect("/login?next=/admin/colleges");
}

export async function addCollegeAction(form: FormData) {
  await admin();
  const p = z.object({ name: z.string().trim().min(3).max(150), city: z.string().trim().min(2).max(80) }).safeParse({ name: form.get("name"), city: form.get("city") });
  if (!p.success) redirect(adminBack("invalid"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_add_college", { p_name: p.data.name, p_city: p.data.city });
  revalidatePath("/admin/colleges");
  redirect(adminBack(error ? "failed" : "added"));
}

export async function addCollegeStaffAction(form: FormData) {
  await admin();
  const p = z.object({ collegeId: z.uuid(), email: z.email().max(254) }).safeParse({ collegeId: form.get("collegeId"), email: String(form.get("email") ?? "").trim() });
  if (!p.success) redirect(adminBack("invalid"));
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_add_college_staff", { p_college: p.data.collegeId, p_email: p.data.email });
  revalidatePath("/admin/colleges");
  redirect(adminBack(error ? "failed" : data === true ? "staffAdded" : "staffMissing"));
}

export async function removeCollegeStaffAction(form: FormData) {
  await admin();
  const p = z.object({ collegeId: z.uuid(), userId: z.uuid() }).safeParse({ collegeId: form.get("collegeId"), userId: form.get("userId") });
  if (!p.success) redirect(adminBack("invalid"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_remove_college_staff", { p_college: p.data.collegeId, p_user: p.data.userId });
  revalidatePath("/admin/colleges");
  redirect(adminBack(error ? "failed" : "staffRemoved"));
}
