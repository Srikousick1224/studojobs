import { z } from "zod";

/**
 * Pure helpers for the ranked job search (migration 017, the `search_jobs` database function).
 * No database access here, so everything can be unit-tested. The page code in job-queries.ts does the calling.
 */

export const JOB_TYPES = ["job", "internship", "freelance"] as const;
export const WORK_MODES = ["remote", "hybrid", "onsite"] as const;
export const LEVELS = ["internship", "entry", "graduate", "junior"] as const;
export const MAX_QUERY_LENGTH = 100;

const oneOf = <T extends string>(list: readonly T[], v: string | undefined): T | null => (v && (list as readonly string[]).includes(v) ? (v as T) : null);

/** The search words as the person typed them, trimmed and cut to a safe length. "" means "no search". */
export function cleanQuery(q: string | undefined | null): string {
  return (q ?? "").trim().slice(0, MAX_QUERY_LENGTH).trim();
}

export interface SearchInput {
  q?: string;
  type?: string;
  mode?: string;
  level?: string;
  paid?: boolean;
  location?: string;
  category?: string;
}

/** The named arguments of `search_jobs`. Anything that is not a known value becomes null (= no filter), like the old search did. */
export function buildSearchArgs(s: SearchInput, query: string, page: number, pageSize: number) {
  const safePage = Math.max(1, Math.floor(Number.isFinite(page) ? page : 1));
  const location = s.location?.trim().slice(0, 100) ?? "";
  return {
    p_query: query,
    p_type: oneOf(JOB_TYPES, s.type),
    p_mode: oneOf(WORK_MODES, s.mode),
    p_level: oneOf(LEVELS, s.level),
    p_paid: s.paid ? true : null,
    p_location: location ? location : null,
    p_category: s.category && /^\d{1,9}$/.test(s.category) ? Number(s.category) : null,
    p_limit: pageSize,
    p_offset: (safePage - 1) * pageSize,
  };
}

/**
 * True when the database has no `search_jobs` yet (the migration was not applied) or cannot run it.
 * PGRST202 = PostgREST cannot find the function; 42883 = Postgres "undefined function" (also covers a missing extension inside it).
 * In that case the app quietly uses the older, plain full-text search instead of showing an error.
 */
export function isMissingFunction(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883";
}

const hitSchema = z.object({
  job_id: z.uuid(),
  score: z.coerce.number(),
  total: z.coerce.number().int().nonnegative(),
  is_fuzzy: z.boolean(),
});
export type SearchHit = z.output<typeof hitSchema>;

/** The function's answer, checked. Returns null when it does not look like what we expect (so the caller can fall back). */
export function parseHits(data: unknown): SearchHit[] | null {
  if (!Array.isArray(data)) return null;
  const hits: SearchHit[] = [];
  for (const row of data) {
    const p = hitSchema.safeParse(row);
    if (!p.success) return null;
    hits.push(p.data);
  }
  return hits;
}

/** Put loaded rows into the order the search ranked them. Ids that have no row (hidden or removed meanwhile) are skipped. */
export function orderByIds<T extends { id: string }>(ids: readonly string[], rows: readonly T[]): T[] {
  const byId = new Map(rows.map((r) => [r.id, r] as const));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const row = byId.get(id);
    if (row && !seen.has(id)) {
      seen.add(id);
      out.push(row);
    }
  }
  return out;
}
