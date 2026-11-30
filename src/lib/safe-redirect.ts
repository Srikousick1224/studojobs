/**
 * Only allow redirects to paths inside our own site. Blocks open-redirect
 * tricks such as "//evil.com" or "https://evil.com" in the ?next= parameter.
 *
 * Control characters are refused outright. URL parsers (browsers and Node) silently delete tabs and line breaks, so "/<tab>/evil.com"
 * used to pass the checks below and was then read as "//evil.com", a link to another site: after logging in, the visitor landed there.
 * (Found in the 2026-11-23 self-review, proven in a real browser by scripts/dev/e2e/open-redirect.mjs, guarded by
 * tests/safe-redirect.test.ts.) No real page address contains a control character.
 */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
const PROBE_ORIGIN = "https://this-site.invalid";

export function safeNextPath(raw: string | null | undefined, fallback = "/") {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || CONTROL_CHARACTER.test(raw)) return fallback;
  // Second layer, currently redundant with the checks above: whatever a URL parser makes of the value must still be on our own origin.
  try {
    if (new URL(raw, PROBE_ORIGIN).origin !== PROBE_ORIGIN) return fallback;
  } catch {
    return fallback;
  }
  return raw;
}
