# Big Engineering Plan: what is implemented, and what is not (2026-11-23)

Nothing below was run against a real Supabase project, a real GitHub repository, or Vercel. "Verified" means run in this build environment: Next.js 16.4.6, a local Postgres 16, PGlite, and **my own stand-in for Supabase** (an imitation, not the real service). The share of the plan this covers is in `docs/PROGRESS_SCORECARD.md` (22 of 56 items = 39.3% done).

## Done and verified here
| Item (plan section) | What exists | How it was checked (2026-11-23, on Next 16.4.6) |
|---|---|---|
| Paged data download, Q16 (built 2026-11-24) | `src/lib/account/paged-read.ts`, export route reads page by page with unique ordering | Unit 10; journey `export-paging` 26/26 on the local stand-in with a 1000/100/25-row cap; 3 planted bugs caught. Not run on real Supabase |
| `npm audit fix`, Q22 (2026-11-24) | `package-lock.json` | 0 advisories; type check, lint, 194 unit tests, build pass |
| Better search, built early ahead of the Stage 4 gate (2026-11-25) | Migration `proposed/20261124000017` + rollback, `src/lib/search/search-core.ts`, ranked path with fallback in `job-queries.ts`, note on `/jobs` | Unit 10; PGlite 64 x 2 suites (16 planted bugs caught); journey `search` 49/49; `member` 36/36 and `a11y` 103/103 re-run. Real Supabase: no. Needs `fuzzystrmatch` extension (live change, needs approval) |
| Static gate on every pull request (s.6) | `ci.yml` jobs `check` and `secrets`; `tsc`, ESLint, secret scan | `tsc` 0 errors, ESLint 0 problems. The workflow itself has **not run on GitHub** |
| Unit tests and database tests (s.6) | `npm test` chains 29 suites: unit tests, PGlite SQL tests, policy matrix, migration tests | exit 0; 174 tests reported in the standard test format, plus the PGlite database suites |
| Browser journeys (s.5 Stage 1, s.6) | 17 scripts in `scripts/dev/e2e/`, run by `scripts/dev/ci-e2e.sh` in 3 phases | Phase A (15 journeys) 780 checks, phase B (2 journeys, with migration 009) 30, phase C (production build) 18: **0 failures** |
| The six must-never-break journeys (s.6) | sign-up `signup` 90 checks; resume, apply, interview, data download `e8` 37; admin approves `admin-review` 19 (also with 009); employer registers a company and posts a role `marketplace` 34 | all pass |
| Accessibility automation (s.6) | `a11y` (axe on every page and mode) 106, `keyboard` 190, `docs/ACCESSIBILITY_CHECKLIST.md` | all pass. The **human** keyboard and screen-reader pass is not done |
| Performance budget (s.6) | `lighthouserc.json`: LCP under 2.5 s, layout shift under 0.1, accessibility score at least 0.9, 5 pages | Lighthouse CI passes. Layout-shift guards: `layout-shift` journey (22) and `tests/layout-stability.test.ts` |
| Open-redirect guard (found 2026-11-23) | `src/lib/safe-redirect.ts`, `tests/safe-redirect.test.ts`, journey `open-redirect` (24 checks) | journey failed 10 of 24 before the fix, passes 24 of 24 after; 3 planted bugs caught by the unit tests |
| Listing-approval hardening, migration 009 (s.7) | `supabase/proposed/20261105000009_...sql` + rollback | PGlite, two-session concurrency test, `moderation009` journey (11). **Not applied anywhere** |
| Resume privacy (s.7) | private bucket rules, `scripts/staging/resume-isolation-test.mjs` | 20 of 20 on the stand-in; real Storage run still to do |
| "No service-role key in the app" guard (s.7) | `tests/no-service-role.test.ts` | passes; planted bug caught |
| Admin review screen, weekly metrics, migration 014 (s.5, s.9) | `/admin/moderation`, `/admin/metrics` | `admin-review` 19, `metrics` 40, PGlite tests. 014 **not applied anywhere** |
| Student account deletion + data download, migration 015 (s.7) | Settings card, `/api/account/export`, `delete_my_account()` | `deletion` 50, PGlite tests. 015 **not applied anywhere** |
| Admin audit log (append-only), migration 016 (s.7) | `private.admin_audit_log`, `/admin/audit` | `audit` 51, PGlite tests. 016 **not applied anywhere** |
| Ops basics (s.5 Stage 2) | `/api/health`, environment banner, no-index off production | `ops` 30, `production-mode` 18 |
| Process and housekeeping (s.3, s.7, s.15) | PR template, Dependabot, monthly audit, `scripts/github/protect-main.sh`, staging runbook, ADRs 0001-0006, decisions list | documents and scripts; `protect-main.sh` has 14 tests against a fake `gh`. **None of it has run on GitHub** |
| Security self-review (s.15) | `docs/SECURITY_REVIEW_2026-11-23.md` | done by me, **not independent** (scorecard item 25 earns only half until a person outside this chat reviews the code) |

## Bugs the gates and reviews found, and I fixed
1. **Dark mode:** mint buttons had white text on mint (`Button.tsx`).
2. **Home page layout shift 0.119** (budget 0.1): the rotating headline word reflowed the line (`RotatingWord.tsx`).
3. **2026-11-22: layout shift up to 0.64 on `/companies`:** the header placeholder was empty (65 px pop-in) and several loading boxes were shorter than the content.
4. **2026-11-22: no browser test for "employer registers a company and posts a role":** `marketplace.mjs` added.
5. **2026-11-23: open redirect after login.** A tab character in the `?next=` link slipped past the check and a browser read it as another website. Proven in a real browser, fixed, three guards added.
6. **2026-11-23: the data download stopped silently at 1000 rows per section** (the hosted API's default limit). It now says so in the file. It also no longer contains the database's search-index column.
7. **2026-11-23: CI jobs had no time limit.** Added `timeout-minutes`.
8. **2026-11-23: my `marketplace` journey assumed the seed student's name,** which the `settings` journey changes. It would have failed in the real CI order. Fixed.
9. **2026-11-23: Next.js 16.4.3 had 7 published advisories.** Upgraded to 16.4.6. `npm audit --omit=dev` now reports 0 vulnerabilities. (7 moderate advisories remain in dev-only linting tools, never shipped: `npm audit fix` in a small separate change.)

## Not done: needs you, real accounts, or later stages
| Item | Why |
|---|---|
| Merge PR #1 and #2, tag `v0.8.0`, switch on branch protection (`protect-main.sh`) | GitHub actions in your account; the zip is not a git repo |
| Decisions A, G, H, S, F, M, E, B, P | Yours; see `docs/DECISIONS_PENDING.md` |
| Staging project, migrations 009-016 applied there, real two-account resume test, Vercel preview and production with separate keys, first admin | Needs your Supabase and Vercel accounts and decisions A, S. Runbook: `docs/STAGING_RUNBOOK.md` |
| Shared rate limits, e-mail for invites, error tracking, backup drill, k6 load test | Code not written; they wait for vendor and domain decisions (ADRs 0004-0006) |
| Independent security review | Two attempts by separate reviewer agents were cut off by the account's usage limit. A human reviewer is recommended before real student data goes in |
| Human keyboard and screen-reader pass, admin two-step login | Need a person |
| Lawyer-reviewed Privacy and Terms (India DPDP Act 2023) | Needs a lawyer |
| Stages 4-5 (smarter search, résumé builder, phone app, Tamil and Hindi, analytics, paid features) | Later stages; 14.5 of 16 items open |
| Private beta with real employers, colleges and students | Business work |
