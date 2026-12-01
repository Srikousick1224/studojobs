/**
 * Shapes the "Download my data" file. Pure functions only (no database), so they can be unit tested.
 *
 * Privacy rules this file enforces:
 *  - internal storage paths are removed (they are not useful to the person and reveal how files are stored);
 *  - each section is labelled "unavailable" instead of failing the whole export when one table cannot be read.
 */
import { MAX_ROWS_PER_SECTION } from "./paged-read";

export const EXPORT_VERSION = 1;

type Row = Record<string, unknown>;
/** `truncated` means a hard limit stopped the read and more rows may exist (see paged-read.ts). */
export type Section = { rows: Row[]; truncated?: boolean } | { unavailable: true };

/** Removed from every row. `storage_path` reveals how files are stored; `search` is the database's search index (a long block of word fragments), not information about the person. */
const INTERNAL_KEYS = ["storage_path", "search"];

/** Returns copies of the rows without internal-only keys. */
export function stripInternal(rows: Row[], keys: string[] = INTERNAL_KEYS): Row[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))));
}

/** Names of the sections whose read was stopped by the hard limit, so the file may be missing rows. (Normal sections are read page by page and are complete.) */
export function incompleteSections(sections: Record<string, Section>): string[] {
  return Object.entries(sections)
    .filter(([, s]) => "rows" in s && s.truncated === true)
    .map(([name]) => name);
}

export function section(result: { data: Row[] | null; error: unknown; truncated?: boolean }): Section {
  if (result.error || !result.data) return { unavailable: true };
  const rows = stripInternal(result.data);
  return result.truncated ? { rows, truncated: true } : { rows };
}

export interface ExportInput {
  role: "student" | "employer";
  generatedAt: Date;
  account: { id: string; email: string };
  sections: Record<string, Section>;
}

export function shapeExport(input: ExportInput) {
  const out: Record<string, unknown> = {};
  for (const [name, s] of Object.entries(input.sections)) out[name] = "unavailable" in s ? { unavailable: true } : s.rows;
  const incomplete = incompleteSections(input.sections);
  return {
    studojob_export_version: EXPORT_VERSION,
    generated_at: input.generatedAt.toISOString(),
    role: input.role,
    account: input.account,
    note:
      input.role === "employer"
        ? "This file holds your own account, company and listings. It does not include candidates' applications or resumes, because that is their personal data."
        : "This file holds the information stored in your own account. Resume files are not included here; download them from your Profile page.",
    data: out,
    // Only present when needed, so a complete file looks exactly as before.
    ...(incomplete.length
      ? {
          incomplete_sections: incomplete,
          incomplete_note: `These sections are larger than this download can hold (${MAX_ROWS_PER_SECTION} rows each) and may be missing rows: ${incomplete.join(", ")}. Tell us and we will send you a complete copy.`,
        }
      : {}),
  };
}

export const exportFileName = (role: string, now: Date) => `studojob-${role}-data-${now.toISOString().slice(0, 10)}.json`;
