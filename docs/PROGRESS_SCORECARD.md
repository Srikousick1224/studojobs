# StudoJob progress scorecard (against "The Big Engineering Plan", 16 Nov 2026)

How to read this: the plan was split into **56 items** of equal weight. An item earns **1** when it is built *and* its automatic checks pass in this build environment, **0.5** when it is partly built or has a known open defect, **0** when it is not built. An item that only has a written decision record (an ADR) earns **0**. Nothing is counted as 100% until it also ran on the real services (see the last group).

**Be careful with the two kinds of "done".** Group 1 and 2 measure *code that exists and passes tests on my local stand-in*. Group 3 measures *the real world* (your accounts, GitHub, Supabase, Vercel, a lawyer, real students). Group 3 is 0 of 15, so **nothing in this project has been proven on a real service yet**.

Last updated: 2026-11-30 (Monday), after the "finish the remaining work" session in folder `studojob-2026-11-29` (unit + PGlite + local stand-in browser journeys on a local PostgreSQL 18). Before that: 2026-11-29, 2026-11-23. Update this file at the end of every working session, and change an item only with evidence.

## Group 1: engineering that I can build and test from here (25 items)
| # | Item (plan section) | Credit | Evidence / note |
|---|---|---|---|
| 1 | Static gate on every pull request: types, lint, secret scan (s.6) | 1 | `ci.yml` jobs; `tsc` 0 errors, `eslint` 0 problems today. The secret-scan job has not run on GitHub (see G3-5) |
| 2 | Unit tests + PGlite database tests gate (s.6) | 1 | `npm test` chains 29 suites (174 unit tests in the standard format, plus the PGlite database suites); exit 0 on 2026-11-23 |
| 3 | Browser journeys scripted for CI (s.5 Stage 1) | 1 | `scripts/dev/ci-e2e.sh`, 17 journey scripts; 828 checks, 0 failures on 2026-11-23 (Next 16.4.6) |
| 4 | Accessibility automation: axe scan, keyboard-only pass, checklist (s.6) | 1 | `a11y.mjs` 106 checks, `keyboard.mjs` 190 checks, `docs/ACCESSIBILITY_CHECKLIST.md`. The human pass is G3-14 |
| 5 | Performance budget gate (Lighthouse CI) (s.6) | 1 | Lighthouse passes on 5 pages, re-checked on Next 16.4.6 on 2026-11-23 (layout shift about 0, was 0.22-0.64 on `/companies` on 2026-11-22 before the fix). Safeguards: `layout-shift.mjs` journey (22 checks, slow-data switch; failed 6 of 22 before the fix) and `tests/layout-stability.test.ts` (3 planted bugs caught) |
| 6 | Row-level-security policy matrix per table and role (s.6, s.7) | 1 | `metrics-and-rls.test.mjs` + DB suites; a planted leaky policy was caught |
| 7 | The six must-never-break journeys all have a browser test (s.6) | 1 | sign-up (`signup.mjs`), resume + apply + interview + data download (`e8.mjs`), admin approves (`admin-review.mjs`), and **employer registers a company and posts a role through the screens: `marketplace.mjs`, added 2026-11-22 (34 checks; it is also the rehearsal of the Stage 1 exit test)** |
| 8 | PR template, definition of done, release checklist (s.15) | 1 | `.github/pull_request_template.md`, `docs/PROCESS.md` |
| 9 | GitHub housekeeping files: Dependabot, monthly audit, branch-protection script (s.3, s.7) | 1 | `dependabot.yml`, `monthly-audit.yml`, `scripts/github/protect-main.sh` (14 tests against a fake `gh`). Switching them on is G3-4 |
| 10 | Staging runbook (s.5 Stage 1) | 1 | `docs/STAGING_RUNBOOK.md` |
| 11 | Listing-approval hardening, migration 009 + rollback + tests (s.7) | 1 | PGlite + two-session concurrency + `moderation009.mjs` journey. Applying it is G3-7 |
| 12 | Resume privacy checks incl. the two-account script for staging (s.7) | 1 | `resume-isolation-test.mjs` 20/20 on the stand-in; `e8.mjs` resume checks. Real Storage run is G3-9 |
| 13 | "No service-role key in the app" guard (s.7) | 1 | `tests/no-service-role.test.ts` (mutation-tested) |
| 14 | Admin review screen: full listing text, scam hints, verification checklist (s.5 Stage 2, s.7) | 1 | `admin-review.mjs` 19 checks, both with and without 009 |
| 15 | Weekly metrics 1-7 as an admin page + migration 014 (s.9) | 1 | `metrics.mjs` 40 checks, PGlite tests |
| 16 | Student self-service account deletion + data download, migration 015 (s.7) | 1 | `deletion.mjs` 50 checks, PGlite tests. Applying it is G3-7 |
| 17 | Admin actions are logged, append-only, migration 016 + `/admin/audit` (s.7) | 1 | `audit.mjs` 51 checks, PGlite tests |
| 18 | Ops basics: `/api/health`, environment banner, no-index off production (s.5 Stage 2) | 1 | `ops.mjs` 30 checks, `production-mode.mjs` |
| 19 | Sign-up journey with a real-Supabase-shaped e-mail flow (s.6 journey 1) | 1 | `signup.mjs` 90 checks, 10 of 10 planted bugs caught |
| 20 | Architecture decision records, decisions list, process doc (s.3, s.14) | 1 | `docs/adr/0001-0006`, `docs/DECISIONS_PENDING.md`, `docs/PROCESS.md` |
| 21 | Shared (cross-server) rate limits (s.5 Stage 2, s.7) | 1 | 2026-11-29: proposed migration 022 `rate_hit()` (one counter per action and person in Postgres, the caller's id always in the key) + `src/lib/security/shared-rate-limit.ts` used by all 9 per-person limits (falls back to memory if 022 is missing). **PGlite** in `ops-db` (5/7 planted SQL bugs caught, 2 equivalent), **unit** `ops.test.ts`. Applied on a local PostgreSQL 18. Not on real Supabase |
| 22 | E-mail for invites and notifications (s.5 Stage 2) | 0.5 | 2026-11-29: proposed migration 024 (private outbox filled from notifications, Settings switches respected, worker token stored only as a hash), `/api/cron/email`, `docs/EMAIL.md` (scheduler: Harish's choice). **PGlite** 10/10 planted bugs; **unit**. Sends nothing real: console driver until decision E (domain + sender) |
| 23 | Error tracking and uptime alerts hook (s.5 Stage 2) | 0.5 | 2026-11-29: `src/instrumentation.ts` + `src/lib/observability/error-event.ts` (redacted: no e-mail, phone, token, id or query string; optional https `ERROR_WEBHOOK_URL`). **Unit** 5/5 planted bugs. No tracker or uptime account connected (needs Harish) |
| 24 | Backup-restore drill and k6 load test scripts (s.5 Stage 2, s.6) | 0.5 | 2026-11-29: `scripts/staging/backup-restore-check.mjs` + `scripts/load/k6-smoke.js` (refuses production-looking addresses). **The drill really ran locally**: pg_dump, pg_restore into a scratch database, checker "Restore matches" (39 tables, 318 rows, 94 policies); a deliberately broken restore was caught. k6 not run (not installed); no drill on staging yet |
| 25 | Independent review, final docs and handoff (s.15) | 0.5 | Final docs and handoff: written and checked (`docs/SECURITY_REVIEW_2026-11-23.md`, `PROJECT_HANDOFF_REPORT.md`, `docs/IMPLEMENTATION_STATUS.md`). **Independent review: not done.** I reviewed my own work (it found a real open-redirect bug), but two attempts at a separate reviewer were cut off by the account's usage limit. Half credit only; it becomes 1 when a person outside this chat reviews the code |

## Group 2: product depth and scale (16 items, plan Stages 4 and 5)
| # | Item | Credit | Note |
|---|---|---|---|
| 1 | Better search | 1 | Built early, ahead of the plan's gate (2026-11-25). Ranked results (title > skills/summary > company), company and skill search, typo tolerance with a "close matches" note, falls back to the old search if migration 017 is missing. Evidence: unit (10), PGlite (64 x 2 suites, 16 planted bugs caught), local stand-in browser journey `search` (49 checks). NOT run on real Supabase; 017 needs the `fuzzystrmatch` extension there (live change, needs approval). Saved searches are a separate item |
| 2 | "Matches your skills" | 1 | Rules score 0-100 (skills 50, city 20 incl. Bengaluru/Bangalore/BLR, type 15, study stage 10, work style 5), "Why this match?", not AI. **Unit** 13/13 planted bugs; **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30 |
| 3 | Opt-in resume parsing | 0.5 | 2026-11-30: "Fill from my old résumé": the student pastes the text; rules (not AI) fill only EMPTY builder fields, in the browser, nothing uploaded. **Unit** 5 tests (found and fixed: long "Skills: ..." lines were missed); **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30. Reading an uploaded PDF is not built (needs a PDF library: ask first) |
| 4 | AI match explanations (a human always decides) | 0.5 | 2026-11-30, with Harish's OK: `@anthropic-ai/sdk` 1.8.0 (pinned), migration 027 (consent + private log, 20/day), `src/lib/ai/*`, "Explain with AI" inside "Why this match?", `docs/AI.md`. Claude Opus 5.5, low effort, server-side safety fallback. **Unit** 7 tests (13/13 planted bugs); **PGlite** 27+27 (12/12 planted SQL bugs); **browser journey** against a local fake Claude (consent, label, exact request with nothing personal, log, turn off). **Never called the real Claude**: needs Harish's Anthropic account and key |
| 5 | Resume builder | 1 | Editor + A4 preview + rule checker, draft in migration 019. **Unit** 15/15; **PGlite** 8/8; **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30. Nobody has printed a PDF by hand yet |
| 6 | Interview preparation | 1 | Checklists per interview + answer practice with rule feedback, migration 020. **Unit** 15/15; **PGlite** 11/12 (1 equivalent); **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30 |
| 7 | Installable phone app (PWA) | 0.5 | Manifest, icons, `sw.js` (v2), plain-HTML `/offline.html`. **Unit** 11 tests (11/11 planted bugs). **Browser journey `pwa.mjs` 8/8 in Edge on 2026-11-30**: the worker registers and controls the page; only the offline page, icons and build files are stored (never a personal page); with the server really unreachable the offline page appears and stays. **Real bug found and fixed**: v1 stored the Next.js /offline page without its JavaScript, so it crashed into "Something went wrong" a second later. Not installed on a real phone yet (needs a deploy with https and a person) |
| 8 | Tamil and Hindi | 0.5 | Header, Find jobs, card badges. **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30 (Tamil and Hindi render, switcher works, no sideways scroll on a phone, axe clean); full menu from 1536 px after a screenshot showed wrapping at 1280 px. **Not reviewed by a native speaker; other pages still English** |
| 9 | Employer analytics | 1 | Migration 021 (needs 014). **Unit** 14/14; **PGlite** 12/12; **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30 (a view is counted once per tab, headless bots ignored, My jobs owner-filter bug fixed) |
| 10 | Saved searches and alerts | 1 | Migration 018, in-app alerts. **Unit** 10/10; **PGlite** 9/11 (2 equivalent); **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30 (save, "1 new", opening marks it seen). E-mail alerts wait for decision E |
| 11 | Background jobs (auto-close at deadline, nudge employers) | 0.5 | 2026-11-29: migration 023 `run_daily_jobs` (closes listings past the deadline, reminds owners about students waiting 7+ days, prunes old counters) + "Run now" on /admin. **PGlite** 8/9 (1 equivalent); the journey ran it from /admin. The automatic daily schedule (pg_cron) is a live change needing your approval |
| 12 | Caching | 1 | 2026-11-29: `src/lib/cache/public-data.ts` (`use cache`, hours, visitor-only client, no cookies) for categories and skill suggestions; refreshed when a new skill is added. **Unit** guard tests; build and journeys ran with it |
| 13 | Public API | 1 | 2026-11-29: `GET /api/v1/jobs` (visitor data only, CORS, 60/min, cached 60 s), `docs/PUBLIC_API.md`. **Unit** 6/6 planted bugs; **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30 |
| 14 | Links to other hiring tools | 1 | 2026-11-29: applicants CSV (Excel/Sheets/ATS, formula-injection safe) and "Add to calendar" `.ics` for interviews. **Unit** 10/10 planted bugs; **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30 (another student gets 404, a visitor 401) |
| 15 | College placement dashboards | 1 | 2026-11-30: migration 026 (consent first: counts only, names only if the student ticks it; officers added by an admin), `/college`, `/admin/colleges`, card in student Settings, in "Download my data". **PGlite** 10/11 (1 equivalent); **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30 |
| 16 | Paid features (featured listings) | 0.5 | 2026-11-30: migration 025 (an admin features a published listing for 1-60 days; labelled "paid promotion"; the private note is not readable through the API: a leak found by the test and fixed). **PGlite** 6/6; **browser journey** `stage4.mjs` (local stand-in, real PostgreSQL 18, Edge) 77/77 on 2026-11-30. Online payment needs decision P and a payment account |

## Group 3: needs you, real accounts or real people (15 items, all 0)
| # | Item | Credit |
|---|---|---|
| 1 | Decisions A, G, H, S answered (Stage 0 gate) | 1 (your written answer, 2026-11-24) |
| 2 | Decisions F, M, E, B, P answered | 0 (F = Bengaluru answered 2026-11-29; M, E, B, P open) |
| 3 | PR #1 and #2 merged, `v0.8.0` tagged, `main` green on GitHub | 0 |
| 4 | Branch protection and dependency alerts switched on (`protect-main.sh`) | 0 |
| 5 | The new CI jobs (browser, accessibility, Lighthouse, secret scan) run green on GitHub | 0 |
| 6 | Staging Supabase + Vercel preview and production with separate keys | 0 |
| 7 | Migrations 009-016 applied to staging, then production | 0 |
| 8 | First admin created by your own SQL (decision A) | 0 |
| 9 | Two-account resume isolation test on real Storage | 0 |
| 10 | Stage 1 exit test live: 1 real job, 1 real student applies, employer sees it | 0 |
| 11 | Domain, e-mail sending, real sign-up e-mail check | 0 |
| 12 | Paid database plan with backups and a restore drill; uptime and error-tracker accounts; `NEXT_PUBLIC_APP_ENV` set and `/api/health` checked | 0 |
| 13 | Lawyer-reviewed Privacy and Terms (India DPDP Act 2023) | 0 |
| 14 | Human keyboard and screen-reader pass, admin two-step login, k6 on staging | 0 |
| 15 | Private beta: 20-30 verified employers, 1-2 colleges, 50 students, 5 applications that get a reply | 0 |

## Total
| Group | Earned | Items | Share |
|---|---|---|---|
| 1. Engineering from here | 23.0 | 25 | 92.0% |
| 2. Product depth and scale | 13.0 | 16 | 81.3% |
| 3. Real world, needs you | 1 | 15 | 6.7% |
| **All** | **37.0** | **56** | **66.1% done, 33.9% left** |

### 2026-12-01: no change in the number (66.1%)
The full browser-journey chain was re-run end to end on Harish's Windows PC (local stand-in): 22 journey runs, 988 checks, 0 failures (Lighthouse skipped: needs a download). This confirms the existing 1s for Group 1 items 3, 4 and 7 on today's code; nothing new can be counted without real services.

### 2026-11-30 (later): 65.2% → 66.1% (37.0 of 56)
+0.5 on Group 2 item 4, AI match explanations (built after Harish said yes; tested against a local fake Claude only).

### 2026-11-30: 46.4% → 65.2% (36.5 of 56)
Group 1 +2.5 (shared rate limits 1; e-mail, error hook, backup/k6 0.5 each). Group 2 +8.0: browser journey `stage4.mjs` 77/77 lifted matches, résumé builder, interview prep, analytics and saved searches to 1; new: caching, public API, links to other tools, college dashboards (1 each), résumé parsing, background jobs, featured listings (0.5 each). Evidence: unit + PGlite + **local stand-in** (a real PostgreSQL 18 on Harish's PC, my imitation of Supabase, Edge). **Still nothing on a real service.**
Left (34.8%): Group 3 14 items = 25.0% (needs you); Group 2 3.5 items = 6.3% (AI explanations need your OK and an API account; PDF parsing, phone install, native-speaker review, pg_cron, payments); Group 1 2 items = 3.6% (independent review; e-mail, tracker and a staging drill need accounts).

### 2026-11-29: 40.2% → 46.4% (26.0 of 56)
Built in a fresh unzip (`final studo\studojob-2026-11-29`), evidence **unit + PGlite only** (no browser journey: no Postgres/Docker running on this PC; nothing on real services). Group 2: +0.5 each for saved searches, résumé builder, PWA, analytics, Tamil/Hindi (items 2 and 6 were already 0.5 and stay 0.5 until a browser journey). Group 3: +1 for decisions A/G/H/S (answered 2026-11-24, not counted before). Every Group 2 item built today goes from 0.5 to 1 only after a browser journey on the local stand-in.
Left (53.6%): Group 3 25.0%, Group 2 11.5 items = 20.5%, Group 1 4.5 items = 8.0%.

### What changed since the last number I gave you (38.4% = 21.5 of 56)
Now 40.2% = 22.5 of 56. Latest change: **+0.5 on Group 2 item 1 (better search)**, built early. Before that, 39.3% = 22 of 56 with **+0.5 on item 25** (final docs, security self-review and handoff are written and checked). Nothing else moved.
Two honest notes from 2026-11-23:
- My self-review found a **real bug in code I had already counted as finished** (an open redirect after login). I did not lower any item, because no scorecard item measured it and the fix, a unit test and a browser test now exist; but it shows that "all my tests pass" is not the same as "no bugs". That is why item 25 gets only half.
- Upgrading Next.js from 16.4.3 to 16.4.6 (7 published security advisories) changed no score; everything was re-run on 16.4.6 and passed.

### What can still raise the number from here
- Independent human review (item 25): +0.5.
- Items 21-24 are code I can build once you choose the vendor or domain (0 today): +4.
- Group 2 (14.5 items open) can be built from here, but the plan puts it after the private beta (Stages 4 and 5). It is 25.9% of the total weight.
- Everything in Group 3 needs you: 15 items, 26.8% of the total weight on its own.
- Left in total: 33.5 of 56 items = 59.8% (Group 3 26.8%, Group 2 25.9%, Group 1 8.0%).
