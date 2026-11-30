import type { RateResult } from "./rate-limit";

/** Reads rate_hit()'s answer ([{ ok, retry_after_seconds }]). null = not understood, so the caller uses its fallback. */
export function readRateHit(data: unknown): RateResult | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  const { ok, retry_after_seconds } = row as { ok?: unknown; retry_after_seconds?: unknown };
  if (typeof ok !== "boolean") return null;
  const wait = Number(retry_after_seconds);
  return { ok, retryAfterSec: ok ? 0 : Number.isFinite(wait) && wait > 0 ? Math.ceil(wait) : 60 };
}
