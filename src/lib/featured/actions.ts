"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

const back = (code: "featured" | "removed" | "invalid" | "failed") => `/admin/featured?msg=${code}`;
async function admin() {
  const v = await getViewer();
  if (!v || v.role !== "admin" || v.isSuspended) redirect("/login?next=/admin/featured");
}

/** The database checks again: admins only, published open listings only, 1-60 days. */
export async function featureJobAction(form: FormData) {
  await admin();
  const p = z.object({ jobId: z.uuid(), days: z.coerce.number().int().min(1).max(60), note: z.string().trim().max(200) }).safeParse({ jobId: form.get("jobId"), days: form.get("days"), note: form.get("note") ?? "" });
  if (!p.success) redirect(back("invalid"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_feature_job", { p_job: p.data.jobId, p_days: p.data.days, p_note: p.data.note || null });
  revalidatePath("/admin/featured");
  revalidatePath("/jobs");
  redirect(back(error ? "failed" : "featured"));
}

export async function unfeatureJobAction(form: FormData) {
  await admin();
  const id = z.uuid().safeParse(form.get("jobId"));
  if (!id.success) redirect(back("invalid"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_unfeature_job", { p_job: id.data });
  revalidatePath("/admin/featured");
  revalidatePath("/jobs");
  redirect(back(error ? "failed" : "removed"));
}
