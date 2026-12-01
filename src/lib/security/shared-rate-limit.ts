import "server-only";
import { createClient } from "@/lib/supabase/server";
import { rateLimit, type RateResult } from "./rate-limit";
import { readRateHit } from "./rate-core";

/**
 * Shared rate limit (migration 022): one counter per action and person in Postgres, the same on every server.
 * If the function is missing or the database cannot answer, it falls back to the in-memory limiter, so a database
 * problem never blocks people and never removes the limit completely.
 */
export async function sharedRateLimit(name: string, max: number, windowMs: number, personId: string): Promise<RateResult> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("rate_hit", { p_name: name, p_max: max, p_window_seconds: Math.max(1, Math.round(windowMs / 1000)) });
    const r = error ? null : readRateHit(data);
    if (r) return r;
  } catch {
    /* fall back below */
  }
  return rateLimit(`${name}:${personId}`, max, windowMs);
}
