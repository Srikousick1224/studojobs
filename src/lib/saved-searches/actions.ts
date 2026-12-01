"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { cleanName, isEmptySearch, jobsUrl, normalizeFilters, saveErrorCode, type MessageCode } from "./core";

const ID = z.uuid();
const back = (code: MessageCode) => `/student/searches?msg=${code}`;

/** Every action re-reads the person from the session; RLS also limits each write to the student's own rows. */
async function student() {
  const viewer = await getViewer();
  if (!viewer || viewer.isSuspended || !viewer.onboarded || viewer.role !== "student") redirect("/login?next=/jobs");
  return viewer;
}

/** Form on /jobs: saves the filters currently in the hidden fields. */
export async function saveSearchAction(form: FormData) {
  const viewer = await student();
  const filters = normalizeFilters(Object.fromEntries(form.entries()));
  if (isEmptySearch(filters)) redirect(back("empty"));
  const supabase = await createClient();
  const { error } = await supabase.from("saved_searches").insert({ student_id: viewer.id, name: cleanName(form.get("name"), filters), filters });
  revalidatePath("/student/searches");
  revalidatePath("/student");
  redirect(back(saveErrorCode(error)));
}

export async function deleteSavedSearchAction(form: FormData) {
  const viewer = await student();
  const id = ID.safeParse(form.get("id"));
  if (!id.success) redirect(back("notFound"));
  const supabase = await createClient();
  const { error } = await supabase.from("saved_searches").delete().eq("id", id.data).eq("student_id", viewer.id);
  revalidatePath("/student/searches");
  revalidatePath("/student");
  redirect(back(error ? "fail" : "deleted"));
}

export async function setAlertsAction(form: FormData) {
  const viewer = await student();
  const id = ID.safeParse(form.get("id"));
  if (!id.success) redirect(back("notFound"));
  const on = form.get("alerts") === "on";
  const supabase = await createClient();
  const { error } = await supabase.from("saved_searches").update({ alerts: on, last_seen_at: new Date().toISOString() }).eq("id", id.data).eq("student_id", viewer.id);
  revalidatePath("/student/searches");
  revalidatePath("/student");
  redirect(back(error ? "fail" : on ? "alertsOn" : "alertsOff"));
}

/** Opening a saved search marks it as seen ("0 new"), then shows the results on /jobs. */
export async function openSavedSearchAction(form: FormData) {
  const viewer = await student();
  const id = ID.safeParse(form.get("id"));
  if (!id.success) redirect("/jobs");
  const supabase = await createClient();
  const { data } = await supabase
    .from("saved_searches")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", id.data)
    .eq("student_id", viewer.id)
    .select("filters")
    .maybeSingle();
  revalidatePath("/student");
  redirect(data ? jobsUrl(normalizeFilters((data.filters ?? {}) as Record<string, unknown>)) : "/jobs");
}
