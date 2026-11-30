/** Saved searches (Group 2 item 10). Pure helpers shared by the server code and tests: no database, no Next.js. */
import { JOB_TYPES, LEVELS, MAX_QUERY_LENGTH, WORK_MODES } from "@/lib/search/search-core";

export const MAX_SAVED_SEARCHES = 10;
/** Above this, the badge says "50+" instead of counting further. */
export const NEW_CAP = 50;

export interface SearchFilters {
  q?: string;
  type?: (typeof JOB_TYPES)[number];
  mode?: (typeof WORK_MODES)[number];
  level?: (typeof LEVELS)[number];
  location?: string;
  category?: string;
  paid?: true;
}

const str = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : "");
const tidy = (s: string, max: number) => s.normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, max).trim();

/** Keeps only known filters with allowed values, tidied, so the same search is always stored the same way (no copies). */
export function normalizeFilters(input: Record<string, unknown>): SearchFilters {
  const out: SearchFilters = {};
  const q = tidy(str(input.q), MAX_QUERY_LENGTH).toLowerCase();
  if (q) out.q = q;
  const type = str(input.type), mode = str(input.mode), level = str(input.level);
  if ((JOB_TYPES as readonly string[]).includes(type)) out.type = type as SearchFilters["type"];
  if ((WORK_MODES as readonly string[]).includes(mode)) out.mode = mode as SearchFilters["mode"];
  if ((LEVELS as readonly string[]).includes(level)) out.level = level as SearchFilters["level"];
  const location = tidy(str(input.location), 100);
  if (location) out.location = location;
  const category = str(input.category);
  if (/^\d{1,9}$/.test(category)) out.category = String(Number(category));
  const paid = str(input.paid);
  if (paid === "1" || paid === "true" || input.paid === true) out.paid = true;
  return out;
}

export const isEmptySearch = (f: SearchFilters) => Object.keys(f).length === 0;

const TYPE_TEXT = { job: "Jobs", internship: "Internships", freelance: "Freelance" } as const;
const MODE_TEXT = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" } as const;
const LEVEL_TEXT = { internship: "Internship level", entry: "Entry-level", graduate: "Graduate", junior: "Junior" } as const;

/** A short human description, e.g. "“react” · Internships · Remote · Bengaluru · Paid only". */
export function describeFilters(f: SearchFilters, categoryName?: string | null): string {
  const parts: string[] = [];
  if (f.q) parts.push(`“${f.q}”`);
  if (f.type) parts.push(TYPE_TEXT[f.type]);
  if (f.mode) parts.push(MODE_TEXT[f.mode]);
  if (f.level) parts.push(LEVEL_TEXT[f.level]);
  if (f.location) parts.push(f.location);
  if (f.category) parts.push(categoryName ?? "One category");
  if (f.paid) parts.push("Paid only");
  return parts.length ? parts.join(" · ") : "All opportunities";
}

/** A default name the student can change. */
export const defaultName = (f: SearchFilters) => describeFilters(f).replace(/[“”]/g, "").slice(0, 60);

/** The /jobs address that runs this search. */
export function jobsUrl(f: SearchFilters): string {
  const sp = new URLSearchParams();
  for (const k of ["q", "type", "mode", "level", "location", "category"] as const) if (f[k]) sp.set(k, String(f[k]));
  if (f.paid) sp.set("paid", "1");
  const s = sp.toString();
  return s ? `/jobs?${s}` : "/jobs";
}

export function cleanName(name: unknown, f: SearchFilters): string {
  const n = tidy(str(name), 60);
  return n || defaultName(f) || "My search";
}

export const newBadge = (n: number) => (n <= 0 ? "" : n >= NEW_CAP ? `${NEW_CAP}+ new` : `${n} new`);

/** Messages shown after an action. Only these fixed texts can appear, chosen by a short code in the address. */
export const MESSAGES = {
  saved: "Search saved. New matching listings will show here and on your dashboard.",
  empty: "Pick at least one filter or search word before saving.",
  dup: "You already saved this search.",
  limit: `You can save up to ${MAX_SAVED_SEARCHES} searches. Delete one first.`,
  off: "Saved searches are not switched on yet. Please try again later.",
  fail: "Something went wrong. Please try again.",
  deleted: "Saved search deleted.",
  alertsOn: "Alerts switched on.",
  alertsOff: "Alerts switched off.",
  notFound: "That saved search was not found.",
} as const;
export type MessageCode = keyof typeof MESSAGES;
export const messageFor = (code: unknown): string | null => (typeof code === "string" && Object.hasOwn(MESSAGES, code) ? MESSAGES[code as MessageCode] : null);

/** Turns a database error into a message code. */
export function saveErrorCode(e: { code?: string | null; message?: string | null } | null | undefined): MessageCode {
  if (!e) return "saved";
  if (e.code === "23505") return "dup";
  if (e.code === "P0001" || /at most 10/.test(e.message ?? "")) return "limit";
  if (e.code === "42P01" || e.code === "PGRST205") return "off";
  return "fail";
}
