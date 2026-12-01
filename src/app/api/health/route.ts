import { connection } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { appEnvironment } from "@/lib/app-env";
import { getSupabaseEnv } from "@/lib/env";
import { buildReport, cached, probeDatabase, statusFor, type DatabaseState } from "@/lib/health/health-core";

/**
 * GET /api/health (also HEAD): for an uptime monitor and for the person on call. Public on purpose, so it says very little.
 * 200 = the app is up and the database answered. 503 = the app is up but the database did not answer, or Supabase is not set up.
 * It reads one row of the public listing list as an anonymous visitor, so it proves the whole path (address, key, schema, row
 * level security) with no special access. The answer is remembered for 10 seconds so the page cannot be used to hammer the database.
 */
const TIMEOUT_MS = 3000;
const REMEMBER_MS = 10_000;

const checkDatabase = cached<DatabaseState>(async () => {
  try {
    const env = getSupabaseEnv();
    if (!env) return "not_configured";
    const client = createClient(env.url, env.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) }) },
    });
    return await probeDatabase(() => client.from("jobs").select("id").limit(1), TIMEOUT_MS, (what) => console.error(`[health] database check failed: ${what}`));
  } catch (e) {
    console.error(`[health] database check could not start: ${e instanceof Error ? e.name : "error"}`);
    return "unavailable"; // whatever goes wrong, the page still answers (with a 503) instead of crashing
  }
}, REMEMBER_MS);

async function respond(withBody: boolean) {
  await connection(); // never built ahead of time and never cached: a health check must describe this moment
  const report = buildReport({ environment: appEnvironment(), sha: process.env.VERCEL_GIT_COMMIT_SHA, database: await checkDatabase(), now: new Date() });
  const init = { status: statusFor(report.database), headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } };
  return withBody ? Response.json(report, init) : new Response(null, init);
}

export const GET = () => respond(true);
export const HEAD = () => respond(false);
