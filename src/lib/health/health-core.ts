import type { AppEnvironment } from "@/lib/app-env";

/**
 * Rules for GET /api/health, kept pure (no Next.js, no database client) so tests can cover every path.
 *
 * The page is meant for an uptime monitor and for the person on call at 2 am ("is it the app or the database?").
 * So the answer is tiny and says only what is safe to say to anybody: a yes/no, which copy this is, which release, and one word
 * about the database. It never contains an address, a key, an error message or a user.
 */
export type DatabaseState = "ok" | "unavailable" | "not_configured";

export interface HealthReport {
  ok: boolean;
  app: "studojob";
  environment: AppEnvironment;
  release: string;
  database: DatabaseState;
  time: string;
}

/** "ok" only when the database answered. Anything else is a 503, so a monitor raises an alert. */
export const statusFor = (database: DatabaseState): 200 | 503 => (database === "ok" ? 200 : 503);

/** The first 7 characters of the commit this build came from, or "unknown". Nothing else from the environment is ever shown. */
export function shortRelease(sha: string | undefined): string {
  const s = (sha ?? "").trim().toLowerCase();
  return /^[0-9a-f]{7,64}$/.test(s) ? s.slice(0, 7) : "unknown";
}

export function buildReport(input: { environment: AppEnvironment; sha: string | undefined; database: DatabaseState; now: Date }): HealthReport {
  return {
    ok: input.database === "ok",
    app: "studojob",
    environment: input.environment,
    release: shortRelease(input.sha),
    database: input.database,
    time: input.now.toISOString(),
  };
}

export type DatabaseQuery = () => PromiseLike<{ error: { code?: string; message?: string } | null }>;

/**
 * Runs one tiny read and decides "ok" or "unavailable". A hung database cannot hang the health check: after `timeoutMs` the answer
 * is "unavailable". `report` receives only an error CODE or name (never a message), for the server log.
 */
export async function probeDatabase(run: DatabaseQuery, timeoutMs: number, report: (what: string) => void = () => {}): Promise<DatabaseState> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), timeoutMs); });
    const result = await Promise.race([Promise.resolve(run()), timeout]);
    if (result === "timeout") { report("timeout"); return "unavailable"; }
    if (result.error) { report(result.error.code ?? "error"); return "unavailable"; }
    return "ok";
  } catch (e) {
    report(e instanceof Error ? e.name : "error");
    return "unavailable";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Remembers the last answer for `ttlMs`, so a flood of requests to this public page costs the database at most one tiny read
 * per period per server. `now` is injected so the rule is testable without waiting.
 */
export function cached<T>(compute: () => Promise<T>, ttlMs: number, now: () => number = Date.now): () => Promise<T> {
  let value: { at: number; v: T } | null = null;
  let inFlight: Promise<T> | null = null;
  return async () => {
    if (value && now() - value.at < ttlMs) return value.v;
    if (inFlight) return inFlight; // several requests at the same moment share one read
    inFlight = compute().then((v) => { value = { at: now(), v }; return v; }).finally(() => { inFlight = null; });
    return inFlight;
  };
}
