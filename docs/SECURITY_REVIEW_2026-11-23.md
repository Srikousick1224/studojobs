# Security self-review, 2026-11-23

**Read this first.** I (the engineer who wrote the code) did this review. It is **not independent**. I tried twice to get separate reviewer agents; both were cut off by the account's usage limit before they wrote any findings. So the "independent review" half of scorecard item 25 stays open. Get a human security reviewer before real students' data goes in.
Everything here ran on a local Postgres 16, PGlite and my stand-in for Supabase. **Nothing ran on real Supabase, GitHub Actions or Vercel.**

## 1. Found and fixed today
| # | Finding | My rating | Evidence | Fix and guard |
|---|---|---|---|---|
| 1 | **Open redirect after login.** `/login?next=/<tab>/evil.example` passed the check; URL parsers delete the tab, so the browser read `//evil.example`. An attacker could e-mail a link to our real login page and send the student to another site right after login. A line break or carriage return in the same place broke the login instead (the page stayed on `/login`) | Medium | In a real browser, before the fix: 14 of 24 checks passed, 10 failed, and the browser asked `evil.example` for a page | `src/lib/safe-redirect.ts` now refuses control characters and checks the result stays on our origin. `tests/safe-redirect.test.ts` (5 tests; 3 planted bugs caught, 1 harmless variant noted: the origin check also covers the backslash rule). Journey `open-redirect` (24 checks, all pass), added to `ci-e2e.sh` |
| 2 | **The data download stopped silently at 1000 rows per section** (the hosted API's default limit), so a heavy user's file would look complete and not be | Low to medium | Read from code; the 1000 limit is Supabase's default and I could not check the real project | `export-shape.ts` adds `incomplete_sections` and a note when a section reaches 1000. 2 unit tests, 3 planted bugs caught. The proper fix (reading page by page) is Q16 in `DECISIONS_PENDING.md` |
| 3 | The download contained the database's search-index column for listings | Low (noise) | Read from code | `search` is now removed with `storage_path` |
| 4 | CI jobs had no time limit (a hung job runs 6 hours) | Low | Read from the workflow | `timeout-minutes` on every job (20, 10, 90 and 10) |
| 5 | **Next.js 16.4.3 had 7 published advisories** (the November 2026 security release) | Moderate (published) | `npm audit --omit=dev`; confirmed on nextjs.org | Upgraded to 16.4.6. `npm audit --omit=dev` now: **0 vulnerabilities**. By my reading none applied to us (no `use cache`, `unstable_cache`, Edge routes or `next/image`; Vercel hosting; Partial Prefetching on), but patching is the official advice |
| 6 | Test flaw: the `marketplace` journey assumed a seed name that the `settings` journey changes; it would have failed in CI | Not security | Failed on the full run | It now reads the current name |

## 2. What I attacked, and what held
Run inside transactions that were rolled back, with "positive controls" so a pass cannot be a silent pass.
| Attack | Result |
|---|---|
| A student calls the four admin functions (audit events, metrics, save snapshot, metric history) | Refused. The admin, as a control, is allowed |
| A student reads or writes the audit table directly; an anonymous caller calls the admin or delete functions | Permission denied |
| A student or employer promotes themselves to admin, or a student edits their own `is_suspended` | Refused ("not allowed to change role or suspension status"); role unchanged |
| A student gives herself employer membership of a company | Refused by row-level security |
| An employer or an admin calls `delete_my_account()` | Refused ("Only a student account can be deleted here") |
| A student deletes her own account (then rolled back) | Account, profile and applications gone; one role-only row in the deletion log (columns: id, deleted_at, role) |
| Audit log | An admin's edit is logged with the admin as actor; the company owner's edit is not; **a plain UPDATE, DELETE or TRUNCATE is refused even for the table owner** (the owner can still switch the protection off; see section 4) |
| Another student reads a victim's applications, résumés, notifications, profile | 0 rows each (the victim sees her own: control). An unrelated employer: 0. The job's own employer sees the application (control) |
| Another student updates the victim's application, inserts one as the victim, deletes the victim's notification | 0 rows, refused, 0 rows |
| A student pushes her own application to "shortlisted" | Refused ("Students can only withdraw an active application") |
| An employer reads the reports table | 0 rows |
| Seven hostile `?next=` values through the real login in a browser | After the fix all stay on our site; a normal `?next=` still works |

Read line by line, no problem found: the delete action (phrase and password checked on the server; files removed first, then the database function, which refuses to delete while files remain), the export route (own rows only through the user's own session, cross-site requests refused, never cached), the health endpoint (no secrets; 10-second cache), the community search (special characters are stripped before they reach the filter, so no filter injection), `dangerouslySetInnerHTML` (2 uses: a constant script and escaped JSON), user-supplied links (the database itself forces `https://` on meeting links and `http(s)://` on websites), security headers (CSP, no framing, nosniff, HSTS, referrer and permissions policies, no `X-Powered-By`), all 3 route handlers, all 14 server-action files (each checks who is calling), the CI workflows (read-only token; `pull_request`, not `pull_request_target`), `protect-main.sh` (validates its input), `resume-isolation-test.mjs` (refuses production, never prints secrets). A pattern scan of the whole project found no keys or tokens.
These were one-off checks. The permanent versions of most of them are in the PGlite suites (`npm run test:metrics-rls`, `test:account-deletion`, `test:admin-audit`, `test:admin-metrics`, `test:migration-009`).

## 3. A mistake in my own review
My first attack run was **invalid**: the local database reads the signed-in user from `request.jwt.claim.sub`, and I had set a different setting, so every session looked logged-out and everything "passed". I noticed because `delete_my_account()` answered "Sign in first". I fixed the harness, added the positive controls above, and re-ran everything. The numbers in this note are from the corrected run.

## 4. Open items (each one is a question in `docs/DECISIONS_PENDING.md`: Q6, Q8 and Q16-Q24)
- Rate limits are per server and login has none of its own beyond Supabase Auth's (ADR 0004).
- The content security policy allows inline scripts (a known, documented limit).
- The admin-only database functions also accept a call with no user id (meant for the service key and SQL console). Safe only while Supabase never issues a logged-in token without a user id.
- The audit log is append-only for the app and for the table owner's normal statements, but the database owner can switch the protection off. Actions in the Supabase dashboard are not logged.
- Account deletion removes files first, then the account. If the second step fails, the résumé rows stay but their files are gone; pressing delete again works (Q23).
- An employer-supplied meeting link is `https://` but can still point at a bad site. A verified employer could do that; the report button is the answer for now (Q24).
- CI actions are pinned by version tag, not by commit; `gitleaks-action` may need a licence key if the repository is in an organisation.
- The HSTS header covers all subdomains for 2 years (Q21): fine on a dedicated domain, think twice before sharing the domain.
- 7 moderate advisories remain in dev-only linting tools (never shipped) (Q22).

## 5. Not checked
Real Supabase settings (e-mail confirmation, password rules, rate limits, the real Storage rules, the real "max rows" setting), Vercel headers and firewall, GitHub Actions, a penetration test of a deployed site, load, third-party services, the legal wording. I did not re-read every row-level-security policy line by line today; they are exercised by the policy-matrix test.

## 6. Before real data goes in
1. An independent human review (row-level-security and Storage policies, auth settings, the deletion flow).
2. Run `scripts/staging/resume-isolation-test.mjs` on staging with two throw-away students.
3. Apply migrations 009-016 on staging first (`docs/STAGING_RUNBOOK.md`), then click through.
4. Set `NEXT_PUBLIC_APP_ENV` on every deployment and check `/api/health`.
5. Answer the open decisions, switch on branch protection and watch the first CI run.
