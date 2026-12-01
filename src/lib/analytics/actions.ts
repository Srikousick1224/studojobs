"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { looksLikeBot } from "./core";

/**
 * Counts one view of a public listing. The database decides what counts (public listings only, never the owner,
 * 5000 a day at most) and stores only a daily number. Here we skip bots and count one view per address per listing
 * per 30 minutes (in memory on this server; approximate by design). Never throws, returns nothing.
 */
export async function recordJobViewAction(jobId: unknown): Promise<void> {
  const id = z.uuid().safeParse(jobId);
  if (!id.success) return;
  const h = await headers();
  if (looksLikeBot(h.get("user-agent"))) return;
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!rateLimit(`view:${ip}:${id.data}`, 1, 30 * 60_000).ok) return;
  try {
    const supabase = await createClient();
    await supabase.rpc("record_job_view", { p_job: id.data });
  } catch {
    /* counting a view must never break the listing page */
  }
}
