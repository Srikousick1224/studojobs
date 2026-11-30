# STUDOJOB — PROJECT HANDOFF REPORT
Date: 2026-11-25 (Wednesday) · Founder: Harish · Supersedes `handoff-report-2026-11-24.md` (still correct for everything it describes; this report adds what changed since, and replaces its section 5 and section 10). Older reports (2026-11-22, 2026-11-14) are stale.

> **Rule for the next chat / Claude Code:** do not say anything is done unless it is marked **verified** here, and always say *which kind* of verification. Never say 100%. Re-run the checks in the appendix before trusting any number.

## Working agreement with Harish (read first)
- He calls the assistant "master". Friendly buddy/teacher tone, honest exact answers, explain new skills, **very low token use**.
- **Correct the grammar of every message he sends** (corrected version + short notes). A plain "Continue" is correct.
- **Every time he types "Continue", START the reply with the percent done and left (from `docs/PROGRESS_SCORECARD.md`) and what is completed; then update project memory and Project docs.**
- Never claim done without verification and the evidence level. **No live database change without his approval.** **Never touch the "Blonde" Supabase project.** Never ask for or print secrets. **He runs the first-admin SQL himself; the assistant never writes or runs it.**
- Master role: senior architect, full-stack developer, UI/UX designer, product manager, database architect, security engineer, startup advisor. Inspect before changing, plan, reusable components, real functionality, test everything, never delete working code without need, explain what / why / how / files / how to test.
- He is a college student in India (AI and Data Science); his PC is Windows/PowerShell. He has only a free Claude plan.

## Evidence levels (use these exact words)
Unit (tsx tests) · PGlite (in-memory Postgres SQL/RLS tests) · Local stand-in (real Postgres 16 + my hand-written imitation of PostgREST/GoTrue/Storage `scripts/dev/local-supabase.mjs` + Playwright) · Real Supabase/GitHub/Vercel (**nothing from the Big Plan has run there**) · Human-verified.

## 1. Vision and objectives
StudoJob: a career ecosystem for students, fresh graduates and beginner-friendly employers — internships, entry-level jobs, freelance, application tracking, community, resources, verified employers and scam reporting. Three promises: verified employers only; beginner first (honest pay or "unpaid"); never left guessing. The Big Engineering Plan (26 pages) has six stages with a gate each: 0 land the code, 1 make it real (staging, first real job), 2 production basics, 3 private beta, 4 product depth, 5 scale.

## 2. Stack and architecture (unchanged)
Next.js 16.4.6 (read `node_modules/next/dist/docs/` before framework code; AGENTS.md), React 19, TypeScript, Tailwind 4, zod 4, Supabase (Auth, Postgres with RLS everywhere, private Storage), Vercel. App never holds the service-role key. Authorization lives in the database. Server Actions re-derive identity from the session. In-memory rate limiter. CSP/HSTS headers. `src/lib/safe-redirect.ts` gates `?next=`. `src/lib/app-env.ts` + `/api/health`. Live Supabase project `studojob` (ref `wudtjvgwscwivaqieywn`): last read-only check 2026-11-14, migrations 001-007 applied, 0 admins, 0 jobs; **no live change was made since**.

## 3. What changed since the 2026-11-24 report (all built 2026-11-24/25 in a fresh unzip + `npm ci`)
| Item | What exists | Verified by (evidence level) |
|---|---|---|
| Baseline | fresh unzip, `npm ci`, type check, lint, `npm test` | all passed before any change (unit, PGlite) |
| **Q16 paged data download** | `src/lib/account/paged-read.ts` (`readAllPages`, `mergePaged`, `chunk`; page 500, hard limit 20 000 rows, `truncated` flag), `export-shape.ts`, `src/app/api/account/export/route.ts` read page by page in a unique order | Unit 10 (`tests/paged-read.test.ts`); local stand-in journey `export-paging` 26/26 with a 1000/100/25-row cap (stand-in got a `/__max-rows` switch); `e8` 37/37 and `deletion` 50/50 re-run; 3 planted bugs caught. **Not run on real Supabase** |
| **Q22 `npm audit fix`** | `package-lock.json` only | 0 advisories; type check, lint, tests, production build pass |
| **Better search (Stage 4 item 1, built early, ahead of the plan's gate)** | Proposed migration `supabase/proposed/20261124000017_better_job_search.sql` + `ROLLBACK_...`: function `public.search_jobs(...)` (security invoker, stable, empty search_path, execute only for anon/authenticated). Ranking: title match > skills/summary > company; company name and skills are searchable; every word must match (AND); minus/quotes/or work; if nothing matches exactly, close matches with typo tolerance (Levenshtein, words of 4+ letters, same first letter, max 1 typo for 4-5 letters, 2 for 6+), flagged `is_fuzzy`. App: `src/lib/search/search-core.ts` (pure helpers), `rankedSearch` + fallback in `src/lib/stage-e/job-queries.ts`, a "No exact matches for “…”. Showing close matches." note on `src/app/(site)/jobs/page.tsx`. **If the function is missing (PGRST202/42883) the old full-text search runs; any other error shows the normal error message.** Typo matching reads titles, company names and skills, **not summaries** (by design) | Unit 10 (`tests/search.test.ts`; 19 planted bugs caught); PGlite `supabase/tests/search-db.test.mjs` 64 checks x 2 suites (planted bugs in the SQL: all real ones caught after I added 5 stronger tests; 1 mutant was equivalent, i.e. changed no behaviour); local stand-in browser journey `scripts/dev/e2e/search.mjs` 49/49 (ranking beats recency, company/skill search, typos, filters, paging, hostile input, axe, phone width, fallback when the function is dropped, loud error on permission denied); `member` 36/36 and `a11y` 103/103 re-run. **Not run on real Supabase. 017 needs the `fuzzystrmatch` extension there = a live database change needing Harish's approval.** Reads all published listings that pass the filters (fine for thousands, not for millions) |
| Test infrastructure | `supabase/tests/pglite-helpers.mjs`, `community-db` and `settings-db` now load `fuzzystrmatch` (017 needs it; the older suites failed until fixed) | `npm test` exit 0 |
| Docs | scorecard (40.2%), `DECISIONS_PENDING` (decisions A/G/H/S recorded, Q16/Q22 marked fixed), `IMPLEMENTATION_STATUS`, `STAGING_RUNBOOK` (apply 009 → 017; staging S = local Supabase + Docker on his PC; the extension note) | read back |
| CI list | `scripts/dev/ci-e2e.sh` now also runs `export-paging` and `search` | **the full `ci-e2e.sh` chain (about 40 minutes) was NOT re-run end to end this session**; only `export-paging`, `search`, `e8`, `deletion`, `member`, `a11y` were run on the final code |

Final checks on this code: `tsc` 0 errors; ESLint 0 errors (0 warnings, lint re-run after the last edit); `npm test` exit 0 = **194 unit tests + 711 PGlite database checks, 0 failures**. Everything else in the 2026-11-24 report (auth, jobs, student, employer, admin, metrics, deletion, audit, health, a11y, Lighthouse: figures from 2026-11-23) is unchanged and not re-run in full.

## 4. Files created or modified this session
`src/lib/account/paged-read.ts` (new), `src/lib/account/export-shape.ts`, `src/app/api/account/export/route.ts`, `src/lib/search/search-core.ts` (new), `src/lib/stage-e/job-queries.ts`, `src/app/(site)/jobs/page.tsx`, `tests/paged-read.test.ts` (new), `tests/search.test.ts` (new), `tests/trust-and-safety.test.ts`, `package.json` (scripts `test:paged-read`, `test:search`, `test:search-db`, chained into `npm test`), `package-lock.json`, `scripts/dev/local-supabase.mjs` (`/__max-rows`), `scripts/dev/e2e/export-paging.mjs` (new), `scripts/dev/e2e/search.mjs` (new), `scripts/dev/ci-e2e.sh`, `supabase/proposed/20261124000017_better_job_search.sql` + `ROLLBACK_...` (new), `supabase/tests/search-db.test.mjs` (new), `supabase/tests/pglite-helpers.mjs`, `supabase/tests/community-db.test.mjs`, `supabase/tests/settings-db.test.mjs`, and the four docs above.

## 5. Current status
**22.5 of 56 plan items = 40.2% done, 59.8% left.** Group 1 (engineering from here) 20.5/25; Group 2 (product depth, Stages 4-5) 2.0/16; Group 3 (real world, needs Harish) 0/15. The 59.8% left: Group 3 26.8% of the total, Group 2 about 25.0%, Group 1 8.0%. **Nothing is proven on a real service.**

## 6. Database and backend
Core tables, enums and the proposed migrations 009-016 are as in the 2026-11-24 report. New: **017** (`search_jobs`, extension `fuzzystrmatch` in schema `extensions`). **Proposed migrations 009-017 are applied nowhere real.** Apply order: 009, then 010 to 017 in number order (skip 008). Backend = Postgres + Supabase only; no e-mail sending, background jobs, error tracker or shared rate limiter.

## 7. Working / not working
Working (stand-in/PGlite/unit): everything above. Not working or not proven: anything on real Supabase/GitHub/Vercel; migrations 009-017 not live, so approval-by-version, metrics, account deletion, audit log and ranked search are **not live**; no independent security review; no human screen-reader pass; legal pages are drafts; the stand-in does not imitate the real API's "Max rows" setting except through my test switch.

## 8. Bugs and unfinished tasks
- Open: all of Group 3 (15 items); independent security review; Q1-Q24 defaults need his confirmation (Q16 and Q22 are now fixed); ADR-only items (shared rate limits, e-mail, error tracking, backup drill, k6); the browser CI job's 90-minute limit is a guess; Group 2 mostly unbuilt.
- Found and fixed this session: (1) type error in the export route (dynamic select text); (2) old export test used a removed constant; (3) fixture limits (students max 30 skills; seeded employer has no company); (4) search DB fixtures that assumed wrong visibility rules; (5) **older PGlite suites broke once 017 existed because the extension was not loaded** — fixed in the helper and two suites; (6) the first search journey crashed on a fixture summary under 20 characters (a database rule) and had two wrong expectations about typo matching (summaries are not typo-matched).
- Build gotchas: see the 2026-11-24 report (use `bash scripts/dev/run-local.sh`; restart the app between journeys; processes die between replies; run long chains in chunks under 10 minutes).

## 9. Decisions and instructions
Decisions given 2026-11-24: **A = (a), G = (a), H = (a), S = local Supabase CLI + Docker Desktop on his Windows PC.** **F (first city) is still blank — ask him once.** M, E, B, P are still open (plan suggestions in `docs/DECISIONS_PENDING.md`). Docker and the Supabase CLI could not be run in the assistant's sandbox, so the local-staging steps are untested by me. Extend, do not redesign ("Studo": violet + mint). New SQL only in `supabase/proposed/` with a ROLLBACK file and a test. Zips exclude `node_modules`, `.next`, `.env*`, `.lighthouseci`, scratch files.

## 10. The exact next task
**Only Harish can unblock the real world (2 minutes): tell the assistant his first city (F).** Then, one simple step at a time (assistant guides, he clicks):
1. Put this code on a new branch of GitHub repo `Srikousick1224/studojobs` and open a pull request so CI runs on GitHub for the first time (the zip is not a git repo; PR #1 = stage E7, PR #2 = stage E8; confirm what is already on GitHub). Fix what CI shows.
2. Merge PR #1/#2, tag `v0.8.0`, run `scripts/github/protect-main.sh` (preview first, then `--apply`; `REVIEWS=0` while he works alone).
3. Create staging (local Supabase + Docker on his PC); apply migrations 009 → 017 with rollbacks ready (never production first; 017 turns on the `fuzzystrmatch` extension, so ask him first); **he runs the first-admin SQL himself**.
4. Run `scripts/staging/resume-isolation-test.mjs`; one real sign-up and one resend (Q13); set `NEXT_PUBLIC_APP_ENV` everywhere and check `/api/health`.
5. Stage 1 exit test: one real job live, one real student applies, the real employer sees it. Human security review before real student data.

**If he only types "Continue" (no accounts needed), build in this order, each marked "built early, ahead of the plan's gate":** (1) finish "matches your skills" (rules, with the reason shown), (2) saved searches and alerts (reuse `search_jobs`), (3) résumé builder, (4) interview preparation, (5) installable phone app (PWA), (6) employer analytics, (7) Tamil and Hindi. **AI items last** and only under the plan's AI rules (tell the student when AI was used, a human decides, no résumé to an outside AI service without consent and a privacy review, log what the AI saw and said). Each item: proposed migration + rollback + PGlite test when SQL is needed, unit tests, a browser journey, re-run type check, lint and `npm test`, then update the scorecard honestly.

## Appendix: restart and run
- A new chat/sandbox is empty: the code exists only in the zip. Unzip into a fresh empty folder, then `npm ci`.
- Checks: `npm run typecheck`, `npm run lint`, `npm test` (about 2-3 minutes).
- Local stack: `bash scripts/dev/up.sh` (Postgres 16 on 54329 + stand-in 54331 + app 3060; applies proposed migrations except 009; `WITH_009=1` adds 009). Journeys: `node scripts/dev/e2e/<name>.mjs` (restart the app with `bash scripts/dev/run-local.sh --no-build` between journeys). Full chain: `bash scripts/dev/ci-e2e.sh` (about 40 minutes; run in chunks).
- Repo files are the source of truth; Project docs hold copies.
