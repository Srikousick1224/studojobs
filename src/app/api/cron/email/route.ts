import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { buildMessage, cronAllowed, maskEmail, pickDriver, type OutboxRow } from "@/lib/email/core";

/**
 * E-mail worker (migration 024). A scheduler Harish chooses (docs/EMAIL.md; not GitHub Actions: no secrets there)
 * calls it with "Authorization: Bearer CRON_SECRET". It claims a batch with EMAIL_WORKER_TOKEN (no service-role key),
 * sends each one, and marks it sent or failed. Driver "console" (default) only logs a masked line: nothing leaves the server.
 */
export async function GET(req: NextRequest) {
  if (!cronAllowed(req.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "not allowed" }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, token = process.env.EMAIL_WORKER_TOKEN;
  if (!url || !key || !token) return NextResponse.json({ error: "e-mail worker is not configured" }, { status: 503 });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("email_claim_batch", { p_token: token, p_limit: 20 });
  if (error) return NextResponse.json({ error: "could not read the outbox" }, { status: 503 });
  const driver = pickDriver(process.env);
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://studojob.example";
  let sent = 0, failed = 0;
  for (const row of (Array.isArray(data) ? data : []) as OutboxRow[]) {
    const msg = buildMessage(row, site);
    let ok = false, why: string | null = null;
    try {
      if (driver === "resend") {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ from: process.env.EMAIL_FROM, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html }),
          signal: AbortSignal.timeout(10_000),
        });
        ok = r.ok;
        if (!ok) why = `HTTP ${r.status}`;
      } else {
        console.log(`[email:console] to=${maskEmail(msg.to)} subject=${JSON.stringify(msg.subject)}`);
        ok = true;
      }
    } catch (e) {
      why = e instanceof Error ? e.name : "error";
    }
    await supabase.rpc("email_mark", { p_token: token, p_id: row.id, p_ok: ok, p_error: why });
    if (ok) sent++; else failed++;
  }
  return NextResponse.json({ driver, sent, failed });
}
