/**
 * Error tracking hook (Group 1 item 23). Builds a small, REDACTED event from a server error. Pure: testable without Next.js.
 * Never included: cookies, authorization headers, query strings, e-mail addresses, phone numbers, tokens, ids in paths.
 */
export interface ErrorEvent {
  at: string;
  app: "studojob";
  env: string;
  release: string | null;
  message: string;
  digest: string | null;
  method: string;
  route: string;
  kind: string;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /\+?\d[\d\s()-]{8,}\d/g;
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const LONG_SECRET = /\b(?:sk|pk|sb|rk|re)_[A-Za-z0-9_]{12,}\b|\b[A-Za-z0-9_-]{32,}\b/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

export function redact(text: string): string {
  return text.replace(JWT, "[token]").replace(EMAIL, "[email]").replace(UUID, "[id]").replace(LONG_SECRET, "[secret]").replace(PHONE, "[phone]");
}

/** "/jobs/3f2a…?q=asha" → "/jobs/[id]": no query string, ids replaced. */
export function safeRoute(path: string): string {
  const p = (path || "/").split(/[?#]/)[0];
  return redact(p).slice(0, 200) || "/";
}

export function toErrorEvent(err: unknown, req: { path?: string; method?: string }, ctx: { routerKind?: string; routeType?: string } | undefined, env: Record<string, string | undefined>, now = new Date()): ErrorEvent {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown error";
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest).slice(0, 64) : null;
  return {
    at: now.toISOString(),
    app: "studojob",
    env: env.NEXT_PUBLIC_APP_ENV || "unknown",
    release: env.VERCEL_GIT_COMMIT_SHA ? env.VERCEL_GIT_COMMIT_SHA.slice(0, 12) : null,
    message: redact(raw).slice(0, 500),
    digest,
    method: (req.method ?? "GET").toUpperCase().slice(0, 10),
    route: safeRoute(req.path ?? "/"),
    kind: [ctx?.routerKind, ctx?.routeType].filter(Boolean).join(":").slice(0, 40) || "server",
  };
}

/** The webhook must be https (no plain http, no other schemes). */
export function webhookUrl(env: Record<string, string | undefined>): string | null {
  const v = env.ERROR_WEBHOOK_URL?.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}
