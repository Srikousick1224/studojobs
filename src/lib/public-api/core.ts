/** Public API v1 (Group 2 item 13). Pure helpers: read the query, shape a listing. Only data any visitor can already see. */
import { JOB_TYPES, LEVELS, WORK_MODES } from "@/lib/search/search-core";

export const MAX_LIMIT = 50;
export const PUBLIC_API_SELECT =
  "id, title, summary, type, work_mode, employment, level, location, is_paid, pay_min, pay_max, pay_period, pay_currency, published_at, application_deadline, companies(name, slug, verification_status)";

export interface ApiQuery { q: string | null; type: string | null; mode: string | null; level: string | null; location: string | null; paid: boolean; limit: number; offset: number }

export function parseApiQuery(sp: URLSearchParams): ApiQuery {
  const pick = (k: string, allowed: readonly string[]) => { const v = sp.get(k); return v && allowed.includes(v) ? v : null; };
  const int = (k: string, d: number, min: number, max: number) => { const v = sp.get(k); return v && /^\d{1,6}$/.test(v) ? Math.min(max, Math.max(min, Number(v))) : d; };
  const text = (k: string, max: number) => { const v = (sp.get(k) ?? "").replace(/\s+/g, " ").trim().slice(0, max); return v || null; };
  return {
    q: text("q", 100),
    type: pick("type", JOB_TYPES),
    mode: pick("mode", WORK_MODES),
    level: pick("level", LEVELS),
    location: text("location", 100),
    paid: sp.get("paid") === "1" || sp.get("paid") === "true",
    limit: int("limit", 20, 1, MAX_LIMIT),
    offset: int("offset", 0, 0, 10_000),
  };
}

export interface PublicJob {
  id: string; title: string; summary: string; url: string;
  type: string; workMode: string; employment: string; level: string; location: string;
  pay: { paid: boolean; min: number | null; max: number | null; period: string | null; currency: string };
  company: { name: string; slug: string; verified: boolean; url: string };
  publishedAt: string | null; deadline: string | null;
}

type Row = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** Shapes a listing. Only public fields; never moderation notes, the creator, or anything about applicants. */
export function toPublicJob(r: Row, site: string): PublicJob | null {
  const co = (Array.isArray(r.companies) ? r.companies[0] : r.companies) as Row | null | undefined;
  if (typeof r.id !== "string" || typeof r.title !== "string" || !co || typeof co.name !== "string") return null;
  const base = site.replace(/\/+$/, "");
  return {
    id: r.id, title: r.title, summary: String(r.summary ?? ""), url: `${base}/jobs/${r.id}`,
    type: String(r.type), workMode: String(r.work_mode), employment: String(r.employment), level: String(r.level), location: String(r.location ?? ""),
    pay: { paid: r.is_paid === true, min: num(r.pay_min), max: num(r.pay_max), period: (r.pay_period as string | null) ?? null, currency: String(r.pay_currency ?? "INR") },
    company: { name: co.name, slug: String(co.slug ?? ""), verified: co.verification_status === "approved", url: `${base}/companies/${String(co.slug ?? "")}` },
    publishedAt: (r.published_at as string | null) ?? null, deadline: (r.application_deadline as string | null) ?? null,
  };
}

export const CORS_HEADERS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" } as const;
