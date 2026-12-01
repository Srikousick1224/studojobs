import "server-only";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { escapeLike } from "@/lib/stage-e/job-view";
import { describeFilters, jobsUrl, NEW_CAP, normalizeFilters, type SearchFilters } from "./core";

export interface SavedSearchView {
  id: string;
  name: string;
  filters: SearchFilters;
  description: string;
  url: string;
  alerts: boolean;
  newCount: number;
  lastSeenAt: string;
}
export interface SavedSearchList {
  rows: SavedSearchView[];
  /** false until migration 018 is applied */
  ready: boolean;
  error: string | null;
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** Listings that match the filters and were published after `since`. RLS returns public listings only. Counts up to NEW_CAP. */
export async function countNewListings(supabase: Client, f: SearchFilters, since: string): Promise<number> {
  let query = supabase.from("jobs").select("id").eq("status", "published").gt("published_at", since);
  if (f.type) query = query.eq("type", f.type);
  if (f.mode) query = query.eq("work_mode", f.mode);
  if (f.level) query = query.eq("level", f.level);
  if (f.paid) query = query.eq("is_paid", true);
  if (f.location) query = query.ilike("location", `%${escapeLike(f.location)}%`);
  if (f.category) query = query.eq("category_id", Number(f.category));
  if (f.q) query = query.textSearch("search", f.q, { type: "websearch", config: "english" });
  const { data, error } = await query.limit(NEW_CAP);
  return error ? 0 : (data ?? []).length;
}

export async function listMySavedSearches(): Promise<SavedSearchList> {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "student") return { rows: [], ready: true, error: null };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_searches")
    .select("id, name, filters, alerts, last_seen_at")
    .eq("student_id", viewer.id)
    .order("created_at", { ascending: true })
    .limit(20);
  if (error) {
    const missing = error.code === "42P01" || error.code === "PGRST205";
    return { rows: [], ready: !missing, error: missing ? null : "Could not load your saved searches. Please refresh." };
  }
  const [categories, rows] = await Promise.all([
    supabase.from("job_categories").select("id, name"),
    Promise.resolve(data ?? []),
  ]);
  const catName = new Map((categories.data ?? []).map((c) => [String(c.id), String(c.name)] as const));
  const views = await Promise.all(
    rows.map(async (r) => {
      const filters = normalizeFilters((r.filters ?? {}) as Record<string, unknown>);
      const lastSeenAt = String(r.last_seen_at);
      return {
        id: String(r.id),
        name: String(r.name),
        filters,
        description: describeFilters(filters, filters.category ? catName.get(filters.category) : null),
        url: jobsUrl(filters),
        alerts: !!r.alerts,
        newCount: r.alerts ? await countNewListings(supabase, filters, lastSeenAt) : 0,
        lastSeenAt,
      };
    }),
  );
  return { rows: views, ready: true, error: null };
}
