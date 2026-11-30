# StudoJob staging runbook (Phase 1)

**Purpose:** try the unapplied database migrations on a *separate test database* before the real one.
**Nothing in this file has been run against any real Supabase project.** Every command below is for you (Harish) to run, or to approve one by one.

## 0. Hard rules
1. Never touch the project named **"Blonde"**.
2. Never paste a password, key or token into chat, git or a zip. Keep them in a password manager or an untracked `.env.local`.
3. Do not use production keys on staging.
4. This runbook does **not** create an admin account. That is your decision (section 3).

## 1. What is waiting to be applied

| # | File (in `supabase/proposed/`) | What it does | Tested where | Rollback file |
|---|---|---|---|---|
| 009 | `20261105000009_job_moderation_hardening_v5.sql` | Edited live listings go back to review; admins approve through `approve_job()`; only admins create catalogue skills | PGlite: applies after 001-007, behaves, rolls back exactly (`npm run test:migration-009`, 26 checks) | `ROLLBACK_20261105000009_...` |
| 010 | `20261112000010_community.sql` | Community tables | PGlite (`npm run test:community-db`) | yes |
| 011 | `20261112000011_community_extras.sql` | Community extras | PGlite | yes |
| 012 | `20261115000012_user_settings.sql` | Saved Settings | PGlite (`npm run test:settings-db`) | yes |
| 013 | `20261115000013_application_autoreply.sql` | Employer auto-reply message when a student applies | PGlite (`npm run test:settings-db`) | yes |
| 014 | `20261117000014_admin_weekly_metrics.sql` | Admin weekly metrics: reply and review times, saved snapshots | PGlite (`npm run test:admin-metrics`; applies 009 first) | yes |
| 015 | `20261118000015_student_account_deletion.sql` | Students delete their own account (`delete_my_account()`); a role-only log of deletions | PGlite (`npm run test:account-deletion`; applies 009 and 014 first) | yes |
| 016 | `20261119000016_admin_audit_log.sql` | Append-only log of admin changes, and the `/admin/audit` screen | PGlite (`npm run test:admin-audit`; applies 009, 014 and 015 first) | yes |

**About migration 008** (`jobs_guard_rereview`): it is kept only in the Project documents. Migration 009 replaces the same function and already contains 008's rule (a live listing edited by its owner goes back to review). **Skip 008.** (This comes from reading both files, not from a test of applying 008 first.)

Apply order: **009, then 010 to 027 in number order** (027 = AI consent + log, see `docs/AI.md`) (added 2026-11-29/30: 018 saved searches, 019 résumé drafts, 020 interview prep, 021 employer analytics (**needs 014**), 022 shared rate limits, 023 daily jobs (the pg_cron schedule is a separate live change needing approval), 024 e-mail outbox (see `docs/EMAIL.md`; Harish stores the worker token hash himself), 025 featured listings, 026 college dashboards; each has a `ROLLBACK_` file and a PGlite test). All of 010-026 applied cleanly on a local PostgreSQL 18 copy on 2026-11-30. The PGlite tests apply them in that order. **None of 009-027 has been applied to any real database.** Migration 017 (`20261124000017_better_job_search.sql`, ranked search with typo tolerance) turns on the `fuzzystrmatch` extension: a live database change, so only with your approval. Without 017 the app uses the old search. Staging plan (decision S): local Supabase with Docker on your Windows PC; I could not run Docker here, so those steps are untested by me. You run the first-admin SQL yourself. Each screen that needs one (`/admin/metrics` needs 014, the delete-account card needs 015, `/admin/audit` needs 016) says so instead of crashing when it is missing.

## 2. Things you must know before applying 009

These are real consequences, found by reading the app code against the SQL:

1. **Admin "Publish" changes.** After 009 an admin can no longer publish with a plain status update. The app now calls `approve_job()` and sends the version the admin saw. Before 009 the app falls back to the old update, so the screen works on both. *Tested: unit-level and PGlite SQL. The screen itself was not clicked on a database that has 009.*
2. **Students typing a brand-new skill.** After 009 only admins can create catalogue skills. The profile now still saves and tells the student which skills were not added. **Founder decision G:** do you want students to be able to suggest skills (needs a small "suggested skills" table), or is an admin-only list fine?
3. **Decision H: listings already live.** 009 does not backfill approvals. A live listing stays live, but the next time its owner edits it, pauses/resumes it, or its company changes name/website/logo, it goes to review. This only causes *more* review, never less. Today there are **0 real listings**, so it costs nothing now. Decide before you have real ones.
4. **Residual risks (accepted for this milestone):** anyone holding the service-role key or a direct database connection can approve listings; a verified company's first publish from draft skips the queue (existing business rule); changing a company's "about" text does not take listings offline.

## 3. Founder decisions needed (I will not decide these)
| # | Decision | Options |
|---|---|---|
| A | How is the first admin made? | (a) you run one SQL line yourself on staging, then production; (b) keep a founder-only path. *I will not write or run this for you.* |
| G | Student-created skills after 009 | admin-only list, or a suggest-a-skill table |
| H | Listings live before 009 | accept "fail-safe" (default) or backfill approvals |
| S | Where is staging? | a second hosted Supabase project (Free plan allows 2 projects per organisation; check your slot), or the local Supabase CLI with Docker |

## 4. Steps (staging only)
1. **Pick staging** (decision S). Hosted: create `studojob-staging` in the same region. Local: `supabase init`, `supabase start`.
2. **Link the CLI to staging only:** `supabase link --project-ref <STAGING_REF>`. Read the ref aloud before every push.
3. **Apply migrations 001-007** from `supabase/migrations/` (`supabase db push`). Check the migration list in the dashboard.
4. **Create synthetic users** through the app's sign-up page: one student, one employer. Make a second employer with an *unverified* company. (No real people's data.)
5. **Make the staging admin** (decision A) with a statement *you* write and read first. Staging only.
6. **Copy** `20261105000009_...sql` and `20261112...` / `20261115...` files into `supabase/migrations/` **only on the staging branch of your work**, then `supabase db push`.
7. **Read-only checks** (safe to run on staging):
   ```sql
   -- 009 present?
   select count(*) from pg_proc where proname = 'approve_job';                       -- expect 1
   select column_name from information_schema.columns
     where table_name = 'jobs' and column_name = 'content_version';                  -- expect 1 row
   -- RLS on for the tables this release uses
   select tablename, rowsecurity from pg_tables
     where schemaname = 'public' and tablename in ('resumes','interviews','notifications','reports','user_settings');
   -- the private resume bucket
   select id, public, file_size_limit from storage.buckets where id = 'resumes';     -- expect public = false
   ```
8. **Click through by hand** (the app pointed at staging via `.env.local`):
   - Student: sign up, complete profile, upload a PDF resume, open it, apply to a job, see the applied status.
   - Employer: create company, request verification, post a job, see the applicant, schedule an interview.
   - Admin: approve the company, publish the job (this exercises `approve_job`), resolve a report.
   - Student: see the interview and the notifications; download "my data" from Settings.
9. **Real two-account resume test:** run `scripts/staging/resume-isolation-test.mjs` with two **throw-away** student accounts on staging (the settings it needs are listed at the top of the file; it refuses to run without `CONFIRM_STAGING=yes` or against the production address, and it never prints passwords or tokens). Then check by hand that employer X can open an applicant's resume, employer Y cannot and student B cannot. (Never proven on real Supabase yet. Storage on the local stand-in is *my imitation*.)
10. **Run Supabase's security advisor** on staging and write down its output.
11. **Rollback rehearsal:** run `ROLLBACK_20261105000009_...sql`, check listings still exist, apply 009 again.
12. **Only after all of the above passes** and you approve, repeat for production with the same order. Production history currently has migrations 001-007.

## 4b. More checks for the newer parts (staging only, after step 12's order is agreed)
1. **Environment name.** Set `NEXT_PUBLIC_APP_ENV` on **every** deployment (`production` only on production, `staging` on staging). Open `/api/health`: it must show the same name and `database: ok`. An unset or unknown value counts as "preview" (banner shown, not indexed), which is the safe direction.
2. **Admin screens.** `/admin/metrics` shows numbers and "Save snapshot" works; `/admin/audit` shows your own approval from step 8 with you as the actor.
3. **Delete my account** with a **throw-away** student who has uploaded a resume: the deletion finishes, the student cannot sign in again, and the dashboard shows that the student's files are gone from Storage.
4. **Download my data** from Settings: open the file; it must hold your data, no `storage_path`, and, only if a section reached 1000 rows, an `incomplete_sections` note.
5. **Real sign-up e-mail check.** In the dashboard, "Confirm email" must be ON. Sign up with a real address of yours, click the link, then press "Resend" once. Both must work (decision Q13).
6. **Branch protection.** `bash scripts/github/protect-main.sh OWNER/REPO` only previews. Add `--apply` when you agree, and `REVIEWS=0` while you work alone.
7. **First CI run on GitHub.** The `browser` job has a 90-minute ceiling that I could not measure; lower it after you see a real run. If the repository belongs to a GitHub *organisation*, `gitleaks-action` may need a free licence key. Lighthouse skips the "is crawlable" check on the local copy because that copy is deliberately noindexed.

## 5. Stop conditions
Stop and do not continue to production if: any click-through step fails; the advisor reports a missing RLS policy; a rollback loses anything besides approval history; the resume test lets the wrong account open a file.

## 6. Exit test for Phase 1
One real job visible on the public site, applied to by a real student account, and seen by a real employer account.
