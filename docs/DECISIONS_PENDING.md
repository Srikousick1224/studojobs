# Decisions only Harish can make

Taken from section 14 of the Big Engineering Plan. **None of these has been answered in writing.** The plan's suggestion is shown, but nothing below has been *decided*; code and SQL that depend on a decision are not applied anywhere real.

| # | Decision | Plan's suggestion | Status | Blocks |
|---|---|---|---|---|
| A | How the first admin account is made | (a) you run one SQL line yourself, on staging first. I will not write or run it for you | ANSWERED 2026-11-24: (a) | Admin click-through on staging |
| G | Can students create new skills after migration 009? | (a) admin-only skill list for now | ANSWERED 2026-11-24: (a) | Applying 009 |
| H | Listings that are live before 009 | (a) leave them live; they go to review on next edit (0 real listings today) | ANSWERED 2026-11-24: (a) | Applying 009 to production |
| S | Where staging lives | (a) a second hosted Supabase project, if your account has a free slot. Never touch the project named "Blonde" | ANSWERED 2026-11-24: local Supabase + Docker on Harish's PC | Stage 1, week 1 |
| F | First market | One city, near you | **ANSWERED 2026-11-29: Bengaluru** (also `FIRST_CITY` in `src/lib/match/match-core.ts`) | Supply plan |
| M | Who is the moderator | You alone in the beta; name a second person before Stage 3 | OPEN | Stage 2 |
| E | Email sender and domain | Buy a domain before Stage 2; use Resend (free plan covers the beta) | OPEN | Stage 2 |
| B | Are the beta goals right (50 students, 10 employers, 30 live listings, 50% replied) | Use as a start; revise after week 4 | OPEN | Nothing yet |
| P | How long is posting free for employers | 3 months, then decide with data; do not charge students | OPEN | Stage 3 |

You can answer in one message, for example: `A (a), G (a), H (a), S (a), F (your city)`.

## Smaller questions raised while building (none blocks local use; my default is what the code does today)
| # | Question | What the code does today |
|---|---|---|
| Q1 | When a student deletes the account, their reports about listings are deleted with it | Deleted. Keep them anonymously instead? |
| Q2 | Replies under a deleted student's community posts | They disappear with the post. Show "deleted user" instead? |
| Q3 | Suspended students cannot delete their own account from the screen | Blocked in the UI. Allow it? |
| Q4 | Google-only accounts delete with the typed phrase only (no password to re-check) | Phrase only |
| Q5 | Admin reads are not logged, and admins have blanket read access | Only admin writes are logged. Add read logging later? |
| Q6 | How long to keep the audit log. The log is append-only for the app, but the database owner can switch the protection off | Kept forever. Ship a copy off-site if you need tamper evidence |
| Q7 | Backups still hold a deleted account until they expire | Say so in the Privacy page once the backup period is known |
| Q8 | Actions taken in the Supabase dashboard or with the service key are not in the audit log | Not logged |
| Q9 | Migration 015 must be applied before the "you can delete your account" wording is true | Not applied anywhere yet |
| Q10 | An unknown `NEXT_PUBLIC_APP_ENV` counts as "preview" (not indexed, banner shown) | Safe default. **Set it to `production` on the production deployment** and check `/api/health` |
| Q11 | `/api/health` answers from a 10-second cache | 10 s |
| Q12 | `protect-main.sh` asks for 1 review, but you can bypass it as the owner | Use `REVIEWS=0` while you work alone |
| Q13 | The sign-up flow depends on real Supabase settings: "Confirm email" on, the 60-second resend limit, resend support with the PKCE flow | Rehearsed on the stand-in only. Send one real sign-up and one resend to yourself on staging |
| Q14 | Unknown or unpublished listing pages answer HTTP 200 with a "not found" page marked noindex (a "soft 404") | Caused by streaming; fine for search engines because of noindex |
| Q15 | The community page shifts by 0.05 when the seeded feed arrives (budget 0.1) | Under budget; watch it |
| Q16 | ~~The data download is cut at the hosted API's 1000-row limit per section~~ **FIXED 2026-11-24** | Paged download (`src/lib/account/paged-read.ts`); journey `export-paging` 26/26 on the local stand-in. Not yet seen on real Supabase |
| Q17 | Admin-only database functions also accept a call with no user id (meant for the service key and the SQL console) | Safe only because Supabase never issues a logged-in token without a user id. Re-check if you add another sign-in provider |
| Q18 | The content security policy still allows inline scripts | Documented in `next.config.ts`; a nonce policy would switch off caching |
| Q19 | Login has no limiter of its own; sign-in attempts rely on Supabase Auth's limits, and the app's other limits are per server (ADR 0004) | As is until the shared rate-limit vendor is chosen |
| Q20 | CI actions are pinned by version tag, not by commit; `gitleaks-action` needs a licence key if the repo belongs to a GitHub organisation | Tags. Check on the first real CI run |
| Q21 | HSTS covers all subdomains for 2 years | Fine for a dedicated domain; think twice if you share the domain with other sites |
| Q22 | ~~7 moderate advisories in dev-only linting tools~~ **FIXED 2026-11-24** | `npm audit fix`: 0 advisories; type check, lint, tests and build pass |
| Q23 | Account deletion removes the résumé files first, then the account. If the second step fails, the résumé rows stay without their files | Files go first so a résumé can never outlive its owner's account; the student sees an error and presses delete again. Keep this order? |
| Q24 | An employer's interview meeting link must start with `https://` but can still lead to a harmful site | A verified employer is trusted and students can report. Add a warning on the interview card ("opens another website")? |

## Decisions recorded 2026-11-24
A = (a), G = (a), H = (a), S = local Supabase + Docker on Harish's PC. F = Bengaluru (2026-11-29). M, E, B, P are still open.
