# How we ship (from the Big Engineering Plan, sections 3, 6, 12, 15)

## 1. Environments (each with its own database and keys)
| Environment | Purpose | Data | Deployed by |
|---|---|---|---|
| Local | Write and test code | Fake demo data | You |
| Preview | One temporary site per pull request | Staging database | Vercel, automatically |
| Staging | Full dress rehearsal | Synthetic users only | Merge to `main` |
| Production | Real students and employers | Real data | A tagged release, after staging passes |
**Not set up yet:** Preview, Staging and Production projects do not exist; see `docs/STAGING_RUNBOOK.md` and `docs/DECISIONS_PENDING.md`.

## 2. One change = one pull request
1. Branch from `main`, named for the job (`feat/resume-parser`).
2. Write the code and its tests together.
3. Open a PR; fill in the template. CI runs: types, lint, unit + SQL + policy tests, secret scan, browser journeys, accessibility scan, performance budget.
4. Look at the preview site, tick the checklist, merge only when everything is green.
5. Staging updates itself. Tag a release (`v0.9.0`) only after staging checks pass.

Rules: migrations are code (rollback file + test, staging first, add before you remove); protect `main` (green CI + one review); risky features ship behind a switch; decisions get an ADR in `docs/adr/`; small weekly releases.

**GitHub settings to turn on yourself** (code cannot do this): branch protection on `main` (require the CI jobs `check`, `secrets`, `browser`), Dependabot alerts, secret scanning. A `CODEOWNERS` file needs your GitHub username, so it is not included.

## 3. Quality layers and where each runs today
| Layer | In CI (after this change) |
|---|---|
| Types, lint, secret scan | Yes (`check`, `secrets`) |
| Unit tests, PGlite SQL tests, policy matrix, metrics queries (29 suites) | Yes (`npm test`) |
| Integration on real local Supabase (CLI + Docker) | **No.** Our "local stand-in" is an imitation of Supabase, not the real thing |
| Browser journeys (Playwright, stand-in) | Yes (`browser`) |
| Automatic accessibility scan (axe) | Yes (`browser`) |
| Human accessibility pass (keyboard, screen reader) | **No**, must be done by a person before each release |
| Performance budget (Lighthouse) | Yes, on 5 pages (`browser`) |
| Layout-shift guard (a page must not jump while it loads) | Yes: `tests/layout-stability.test.ts` (`check`) and the `layout-shift` journey (`browser`) |
| Open-redirect guard (`?next=` must stay on this site) | Yes: `tests/safe-redirect.test.ts` (`check`) and the `open-redirect` journey (`browser`) |
| Load test (k6) | **No** |

## 4. The six journeys that must never break
| # | Journey | Browser test today |
|---|---|---|
| 1 | Student signs up and completes a profile | Covered: `signup` (90 checks: the real sign-up form, the e-mail link, resend; 10 planted bugs caught) |
| 2 | Student uploads a resume and applies | Covered: `e8` |
| 3 | Employer registers a company and posts a job | Covered: `marketplace` (34 checks: through the screens, then admin approval, search, apply, shortlist) |
| 4 | Admin approves a listing and it appears in search | Covered: `admin-review` (database without migration 009), `moderation009` (with it, phase B) and `marketplace` |
| 5 | Employer schedules an interview; student sees it | Covered: `e8` |
| 6 | A user downloads their data | Covered: `e8` and `deletion` |

All of these ran on the **local stand-in**, not on real Supabase. Journey 1 also depends on real Supabase's e-mail settings (`docs/DECISIONS_PENDING.md`, Q13).

**Rules learned the hard way**
- The journeys share one database and run in the order listed in `scripts/dev/ci-e2e.sh`. A journey must never assume seed values that another journey changes. On 2026-11-23 `marketplace` looked for the seed student's name "Asha Verma", but `settings` renames her to "Asha Kumar": it passed alone and would have failed in CI.
- `npm run build` also type-checks the files in `tests/`. A type error in a new test breaks the production build.
- Where I worked (a cloud container) a tool call ends after about 10 minutes and background processes stop when a reply ends, so long chains were run in chunks. This does not apply to GitHub Actions.

## 5. Definition of done
Works in the browser at phone and desktop width; has a test that fails without the change; type check, lint and tests pass; does not break the six journeys; someone who did not write it has read it; the report says honestly where it was tested (unit, PGlite, local stand-in, staging, production).

## 6. Release checklist
1. All checks green on the PR. 2. Worked on staging with real sign-in and real storage. 3. Database changes applied to staging first; rollback ready. 4. Backups on, last one under a day old. 5. Release in a quiet hour, not Friday night. 6. After release: open home, sign in, open a listing, apply with a test student, check the error tracker. 7. Write the release note.

## 7. If something breaks in production
1. Stop the harm first (hide the page or listing, switch the feature off). 2. Write down the time and what you saw. 3. Tell affected people, plainly, without blame. 4. Fix with a test that fails before and passes after. 5. If personal data may be exposed: change keys, check logs, ask a lawyer about the duty to report *before* announcing. 6. Within a week write 5 lines: what happened, why, what changed, what we check next time.

## 8. Weekly note (15 minutes, Sunday)
```
Week of: ____
Numbers (supabase/metrics/01..07): replied applications __% | active listings __ | verified employers __ | complete profiles __ | applications per live listing __ | time to review __h (proxy) | upheld reports per 100 listings __
What went well:
What went badly:
One decision from the numbers:
Next week's goals (max 3):
```
Rules: under 100 students a number moves by chance, so look at 3 weeks of direction. Never celebrate sign-ups alone. If metric 1 stays under 30% for a month, stop adding features and fix supply.
Run the queries: paste each file in `supabase/metrics/` into the Supabase SQL editor (read-only).
