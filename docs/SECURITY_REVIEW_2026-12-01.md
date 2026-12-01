# Security self-review of the 2026-11-29 → 12-01 work (NOT an independent review)

Scope: migrations 018-027 and the new app code (match, saved searches, résumé builder + parsing, interview prep, PWA, analytics, Tamil/Hindi, AI, college dashboards, featured listings, e-mail outbox, CSV/calendar, public API, caching, shared rate limits, error hook). Written by the assistant that built it, so it is a self-check: plan item 25 still needs an independent human reviewer.

## Real problems found and fixed during the work
| Problem | How it was found | Fix |
|---|---|---|
| "My jobs" and the edit page listed other companies' published listings | PGlite fixture while building analytics | owner filter `myCompanyIds()`, locked by a unit test |
| The admin's private note on a featured listing was readable by any signed-in user | PGlite test (column grant too wide) | only `job_id, featured_until` granted; admins read notes via `admin_featured_jobs()` |
| A GitHub workflow would have held repository secrets (project rule: none in CI) | the existing `no-service-role` guard test | workflow removed; scheduler is Harish's choice (`docs/EMAIL.md`) |
| Offline page crashed into an error page | Edge journey with the server really down | plain `public/offline.html`, worker cache v2 |
| Résumé "Skills: …" long lines missed; duplicate-skill spelling | unit tests | parser and tidy fixes |
| Turning AI on refreshed the page and closed the open box | browser journey | no refresh after consent actions |

## Checklist (2026-12-01)
| Check | Result |
|---|---|
| Every new table has RLS on; visitors revoked; blanket UPDATE/DELETE and "make it mine" take-overs tested | yes (PGlite, 018-027; planted-bug runs: all non-equivalent SQL bugs caught) |
| Private schema tables (rate buckets, e-mail outbox, AI log, daily runs) unreachable through the API | yes (PGlite) |
| Server Actions re-read identity from the session and check the role | yes, except `recordJobViewAction` (public on purpose; see below) |
| No redirect built from user input; messages chosen by fixed codes | yes (grep + unit tests) |
| No `dangerouslySetInnerHTML` except the escaped JSON-LD that existed before; no `eval` | yes (grep) |
| Server-only secrets (`ANTHROPIC_API_KEY`, `CRON_SECRET`, `EMAIL_WORKER_TOKEN`, `RESEND_API_KEY`, `ERROR_WEBHOOK_URL`) never in client code; `.env.example` blank | yes (grep + guard test) |
| No service-role key anywhere; the e-mail worker uses a token whose hash is in the database | yes |
| CSV export safe against spreadsheet formulas; calendar text escaped; e-mail HTML escaped; only https links | yes (unit tests) |
| AI: consent first, minimal data, label, log, daily limits, nothing shown if logging fails | yes (unit, PGlite, journey vs fake Claude) |
| Error events redacted (e-mail, phone, tokens, ids, query strings) | yes (unit) |

## Known, accepted limits (write them down, decide later)
- **View counts are approximate.** `recordJobViewAction` is public; the per-address limit trusts the first `x-forwarded-for` value, which a script can fake. The database caps a listing at 5000 views a day and ignores the owner. Fine for analytics; never use view counts for money.
- **Public API** is rate limited in memory per server (60/min per address); the cache (60 s) absorbs bursts.
- **Placement officers** are trusted after an admin checks them by phone or official e-mail; that check is a human process.
- **AI provider**: the minimal input still goes to Anthropic once a student agrees; the privacy page says so. The plan's privacy review should confirm this before switching it on.

## Still needed
An independent human security review (plan item 25), and the same checks on real staging with the real Supabase API.
