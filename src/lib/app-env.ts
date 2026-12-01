/**
 * Which copy of StudoJob is this? Only "production" is used by real students and employers. Every other copy (staging, a Vercel
 * preview, a developer's computer) holds practice data, so it shows a warning banner and asks search engines to stay away.
 *
 * Pure functions on purpose: no "server-only", no Next.js imports. That lets next.config.ts (headers) and the unit tests use the
 * very same rule as the pages, so the three can never disagree.
 *
 * How the copy is decided (first match wins):
 *   1. NEXT_PUBLIC_APP_ENV, when set. Known names: production, staging, preview, local. Set it on EVERY deployment.
 *      An unknown value (a typo such as "prod") counts as "preview": a test copy is never mistaken for production, and a
 *      production typo shows itself at once (banner on the page, "preview" in /api/health) instead of failing quietly.
 *   2. VERCEL_ENV: "production" or "preview" (Vercel sets this by itself).
 *   3. NODE_ENV: "production" means a plain production build; anything else is a developer's computer, "local".
 */
export type AppEnvironment = "production" | "staging" | "preview" | "local";

const KNOWN: readonly AppEnvironment[] = ["production", "staging", "preview", "local"];

export function resolveAppEnvironment(env: Record<string, string | undefined>): AppEnvironment {
  const explicit = env.NEXT_PUBLIC_APP_ENV?.trim().toLowerCase();
  if (explicit) return (KNOWN as readonly string[]).includes(explicit) ? (explicit as AppEnvironment) : "preview";
  const vercel = env.VERCEL_ENV?.trim().toLowerCase();
  if (vercel === "production") return "production";
  if (vercel === "preview") return "preview";
  return env.NODE_ENV === "production" ? "production" : "local";
}

/** The copy this process is running as. */
export const appEnvironment = (): AppEnvironment => resolveAppEnvironment(process.env);

/** Only production may be found by search engines. */
export const allowsSearchEngines = (e: AppEnvironment): boolean => e === "production";

/** The warning shown at the top of every page of a non-production copy, or null for production (no banner, ever). */
export function bannerText(e: AppEnvironment): string | null {
  switch (e) {
    case "production":
      return null;
    case "staging":
      return "Staging copy of StudoJob. Practice data only: please do not enter real personal details.";
    case "preview":
      return "Preview copy of StudoJob. Practice data only: please do not enter real personal details.";
    case "local":
      return "Local test copy of StudoJob. Practice data only.";
  }
}
