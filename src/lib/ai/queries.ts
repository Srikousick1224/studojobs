import "server-only";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { aiConfigured } from "./claude";

/** enabled = the server has a key AND migration 027 exists; consent = this student said yes. */
export async function getAiState(): Promise<{ enabled: boolean; consent: boolean }> {
  const v = await getViewer();
  if (!v || v.role !== "student" || !aiConfigured()) return { enabled: false, consent: false };
  const supabase = await createClient();
  const { data, error } = await supabase.from("ai_consents").select("student_id").eq("student_id", v.id).maybeSingle();
  return { enabled: !error, consent: !!data };
}
