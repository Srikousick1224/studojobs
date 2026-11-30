/**
 * Reads "everything this person has" page by page. Pure functions (no database), so they can be unit tested.
 *
 * Why it exists: the hosted Supabase API returns at most "Max rows" rows per request (1000 unless the project owner changed it),
 * however many were asked for. A person with more rows in one section would silently get an incomplete file
 * (Q16 in docs/DECISIONS_PENDING.md, found in the 2026-11-23 self-review).
 *
 * Three rules keep it correct whatever the project's cap is, even a cap lower than the page size:
 *  1. The next page starts after the rows we actually received, never after the number we asked for. (Asking for 500 and getting
 *     100 back, then jumping to row 500, would skip 400 rows without any error.)
 *  2. It stops on an EMPTY page, never on a short one, because a short page can also mean "the cap cut it".
 *  3. Every page query must be ordered by a unique key (the caller's job), otherwise pages can overlap or skip.
 * If a hard limit is reached, the result says so (`truncated`) and the file warns the person instead of looking complete.
 */
type Row = Record<string, unknown>;

export interface PageResult { data: Row[] | null; error: unknown }
/** Asks for rows `from` to `to` (both included) of ONE query that is already filtered and ordered by a unique key. */
export type PageFetcher = (from: number, to: number) => PromiseLike<PageResult>;
export interface PagedResult extends PageResult { truncated: boolean }

/** Rows asked for per request. Below the hosted default cap of 1000, so a normal project needs no extra round trips beyond the final empty one. */
export const PAGE_SIZE = 500;
/** Most rows kept per section, so a runaway table cannot exhaust the server's memory. */
export const MAX_ROWS_PER_SECTION = 20_000;
/** Most requests per section. With a cap of 100 rows per request this still covers the row limit above. */
export const MAX_PAGES_PER_SECTION = 400;

const NO_DATA = new Error("The database returned no data.");

export async function readAllPages(
  fetchPage: PageFetcher,
  opts: { pageSize?: number; rowLimit?: number; maxPages?: number } = {},
): Promise<PagedResult> {
  const pageSize = Math.max(1, opts.pageSize ?? PAGE_SIZE);
  const rowLimit = opts.rowLimit ?? MAX_ROWS_PER_SECTION;
  const maxPages = opts.maxPages ?? MAX_PAGES_PER_SECTION;
  const rows: Row[] = [];
  for (let page = 0; page < maxPages && rows.length < rowLimit; page++) {
    const res = await fetchPage(rows.length, rows.length + pageSize - 1);
    if (res.error || !res.data) return { data: null, error: res.error ?? NO_DATA, truncated: false };
    if (res.data.length === 0) return { data: rows, error: null, truncated: false };
    rows.push(...res.data);
  }
  // A hard limit stopped the loop. One more look tells "exactly the end" from "more rows exist". If that look fails, assume more exist.
  const probe = await fetchPage(rows.length, rows.length);
  return { data: rows, error: null, truncated: !!probe.error || !probe.data || probe.data.length > 0 };
}

/** Joins the results of several reads of one section (for example one read per group of ids). One failure makes the whole section unavailable. */
export function mergePaged(parts: PagedResult[]): PagedResult {
  const bad = parts.find((p) => p.error || !p.data);
  if (bad) return { data: null, error: bad.error ?? NO_DATA, truncated: false };
  return { data: parts.flatMap((p) => p.data ?? []), error: null, truncated: parts.some((p) => p.truncated) };
}

/** Splits a list into groups of at most `size` (a filter such as `id in (...)` must not make the request address too long). */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += Math.max(1, size)) out.push(items.slice(i, i + Math.max(1, size)));
  return out;
}
