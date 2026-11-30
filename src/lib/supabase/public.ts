import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "@/lib/env";

/**
 * A cookie-less client that always acts as a logged-out VISITOR (publishable key, no session). Safe for cached and public
 * reads: row-level security gives it only what any visitor may see. Never use it for anything personal.
 */
export function createPublicClient() {
  const env = getSupabaseEnv();
  if (!env) return null;
  return createClient(env.url, env.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}
