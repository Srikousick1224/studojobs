import { z } from "zod";

/**
 * How the admin audit log (migration 016) is read and worded. Pure functions only (no database, no "server-only"),
 * so they are unit-tested in tests/audit-core.test.ts. The rows come from public.admin_audit_events().
 * The log keeps only the NAMES of changed columns and the before/after of a few state columns (status, verification_status,
 * is_suspended, role), so a sentence here can never show a person's data: it is not in the log to begin with.
 */

export const PAGE_SIZE = 50;

const detailSchema = z.object({
  changed: z.array(z.string()).default([]),
  from: z.record(z.string(), z.unknown()).default({}),
  to: z.record(z.string(), z.unknown()).default({}),
});

export const eventSchema = z.object({
  id: z.coerce.number().int().positive(),
  at: z.string().min(10),
  actor_id: z.string(),
  actor_name: z.string().nullable(),
  action: z.enum(["insert", "update", "delete"]),
  target_table: z.string(),
  target_id: z.string().nullable(),
  detail: detailSchema,
});
export type AuditEvent = z.infer<typeof eventSchema>;

export interface ParsedEvents {
  events: AuditEvent[];
  skipped: number; // rows that did not match the shape: counted, never hidden
  count: number;   // every row the database returned, readable or not
  oldestId: number | null; // the smallest id among ALL rows, readable or not: the next page starts below it
}

/** Rows that do not match the shape are COUNTED, never hidden, so a changed database cannot silently make events disappear. */
export function parseEvents(rows: unknown): ParsedEvents {
  if (!Array.isArray(rows)) return { events: [], skipped: 0, count: 0, oldestId: null };
  const events: AuditEvent[] = [];
  let skipped = 0;
  let oldestId: number | null = null;
  for (const row of rows) {
    const id = Number((row as { id?: unknown } | null)?.id);
    if (Number.isFinite(id) && id > 0 && (oldestId === null || id < oldestId)) oldestId = id;
    const r = eventSchema.safeParse(row);
    if (r.success) events.push(r.data); else skipped++;
  }
  return { events, skipped, count: rows.length, oldestId };
}

/** The id to ask for the next (older) page, or null when this page was not full (so nothing older is left). */
export function pageCursor(count: number, oldestId: number | null): number | null {
  return count >= PAGE_SIZE ? oldestId : null;
}

const TABLE_LABEL: Record<string, string> = {
  jobs: "listing",
  companies: "company",
  company_verifications: "company verification request",
  reports: "report",
  profiles: "account",
  student_profiles: "student profile",
  applications: "application",
  interviews: "interview",
  resumes: "resume record",
  community_posts: "community post",
  community_comments: "community comment",
};
export const tableLabel = (table: string) => TABLE_LABEL[table] ?? table.replace(/_/g, " ");
const article = (word: string) => (/^[aeiou]/i.test(word) ? "an" : "a");
const withArticle = (word: string) => `${article(word)} ${word}`;

const STATE_COLUMNS = ["status", "verification_status", "role"] as const;
const show = (v: unknown) => (v === null || v === undefined ? "none" : typeof v === "boolean" ? (v ? "yes" : "no") : String(v).replace(/_/g, " "));
const humanColumn = (c: string) => c.replace(/_/g, " ");
const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

function stateChange(col: (typeof STATE_COLUMNS)[number], from: unknown, to: unknown): string {
  const name = col === "verification_status" ? "verification status" : col === "role" ? "account type" : "status";
  return `${name} ${show(from)} → ${show(to)}`;
}

/** One plain sentence for one event. Never includes a value other than the state columns above. */
export function describeEvent(e: AuditEvent): string {
  const label = tableLabel(e.target_table);
  if (e.action === "insert") return `Created ${withArticle(label)}.`;
  if (e.action === "delete") return `Deleted ${withArticle(label)}.`;
  const { changed, from, to } = e.detail;
  if (changed.length === 1 && changed[0] === "is_suspended") {
    return to.is_suspended === true ? `Suspended ${withArticle(label)}.` : `Lifted the suspension on ${withArticle(label)}.`;
  }
  const parts: string[] = [];
  for (const col of STATE_COLUMNS) if (col in to) parts.push(stateChange(col, from[col], to[col]));
  if ("is_suspended" in to) parts.push(to.is_suspended === true ? "suspended" : "lifted the suspension");
  const handled = new Set<string>([...STATE_COLUMNS, "is_suspended"]);
  const others = changed.filter((c) => !handled.has(c)).map(humanColumn);
  if (others.length) parts.push(`${parts.length ? "also changed " : "changed "}${list(others)}`);
  return `Updated ${withArticle(label)}${parts.length ? `: ${parts.join("; ")}` : ""}.`;
}

export const shortId = (id: string | null) => (id ? id.slice(0, 8) : "no id");

/** "20 Nov 2026, 07:14 UTC". The server's own clock zone never leaks in: the page always says UTC. */
export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
  return `${day}, ${time} UTC`;
}

/** The `before` query value: digits only, so nothing but a number ever reaches the database. */
export function parseBefore(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !/^\d{1,15}$/.test(value)) return null;
  const n = Number(value);
  return n > 0 ? n : null;
}
