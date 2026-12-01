import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * Caching (Group 2 item 12). Reference data that every visitor sees the same way, read as a visitor and kept in the
 * server cache for hours. Nothing personal is ever cached here. Admin changes can refresh it with revalidateTag("reference").
 */
export async function cachedCategories(): Promise<{ id: number; name: string }[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("reference", "categories");
  const supabase = createPublicClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("job_categories").select("id, name").order("name");
  if (error || !Array.isArray(data)) return [];
  return data.flatMap((r) => (typeof r.id === "number" && typeof r.name === "string" ? [{ id: r.id, name: r.name }] : []));
}

export async function cachedSkillNames(): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("reference", "skills");
  const supabase = createPublicClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("skills").select("name").order("name").limit(80);
  if (error || !Array.isArray(data)) return [];
  return data.flatMap((r) => (typeof r.name === "string" ? [r.name] : []));
}
