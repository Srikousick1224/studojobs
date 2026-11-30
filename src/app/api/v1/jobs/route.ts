import { NextResponse, type NextRequest } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import { rateLimit } from "@/lib/security/rate-limit";
import { escapeLike } from "@/lib/stage-e/job-view";
import { CORS_HEADERS, parseApiQuery, PUBLIC_API_SELECT, toPublicJob } from "@/lib/public-api/core";

/**
 * GET /api/v1/jobs — published, unexpired listings as JSON (docs/PUBLIC_API.md). Read as a logged-out visitor, so
 * row-level security returns exactly what the public Find jobs page shows. 60 requests per minute per address.
 */
export async function GET(req: NextRequest) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const limit = rateLimit(`api-v1:${ip}`, 60, 60_000);
  if (!limit.ok) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { ...CORS_HEADERS, "Retry-After": String(limit.retryAfterSec) } });
  const supabase = createPublicClient();
  if (!supabase) return NextResponse.json({ error: "Not configured" }, { status: 503, headers: CORS_HEADERS });
  const q = parseApiQuery(req.nextUrl.searchParams);
  let query = supabase.from("jobs").select(PUBLIC_API_SELECT, { count: "exact" }).eq("status", "published");
  if (q.type) query = query.eq("type", q.type);
  if (q.mode) query = query.eq("work_mode", q.mode);
  if (q.level) query = query.eq("level", q.level);
  if (q.paid) query = query.eq("is_paid", true);
  if (q.location) query = query.ilike("location", `%${escapeLike(q.location)}%`);
  if (q.q) query = query.textSearch("search", q.q, { type: "websearch", config: "english" });
  const { data, error, count } = await query.order("published_at", { ascending: false }).order("id").range(q.offset, q.offset + q.limit - 1);
  if (error) return NextResponse.json({ error: "Could not load listings" }, { status: 503, headers: CORS_HEADERS });
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? req.nextUrl.origin;
  const jobs = (data ?? []).flatMap((r) => { const j = toPublicJob(r as Record<string, unknown>, site); return j ? [j] : []; });
  return NextResponse.json(
    { version: 1, total: count ?? jobs.length, limit: q.limit, offset: q.offset, jobs },
    { headers: { ...CORS_HEADERS, "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
  );
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}
