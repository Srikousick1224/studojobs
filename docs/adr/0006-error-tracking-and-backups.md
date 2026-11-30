# ADR 0006 — Error tracking, monitoring and backup drills

Status: **proposed**, blocked on decision **S** (staging exists) and a vendor choice. Date: 2026-11-21.

## Context
Today the app writes errors to the server log only. `/api/health` exists (200 or 503, no secrets) but nothing watches it. Backups are whatever the Supabase plan gives; nobody has ever restored one.

## Proposed
1. **Uptime:** point a free uptime monitor (UptimeRobot or Better Stack free plan) at `https://<domain>/api/health` every 5 minutes, alert to your phone and email. No code needed. The endpoint already returns 503 when the database is unreachable.
2. **Error tracking:** Sentry (free developer plan) via Next's `instrumentation.ts` (`onRequestError`). Rules I would enforce in code and in a test: no request bodies, no cookies, no emails, no resume content, no free-text from users in events; user id only as an opaque hash. Without a vendor account, a vendor-neutral hook that writes one structured JSON line per server error (route, digest, status) is the safe first step.
3. **Backups:** on the paid Supabase tier, enable daily backups and point-in-time recovery. On free, a weekly `pg_dump` run from a GitHub Action to private storage is the fallback. Either way, **a backup that has never been restored is a hope, not a backup**: once staging exists, run a restore drill into a scratch project, run `scripts/staging/resume-isolation-test.mjs` against it, and write the date in `docs/STAGING_RUNBOOK.md`. Repeat quarterly.
4. **Load:** a small k6 script (search, job page, login) against staging only, never production, never with real accounts. Target for the beta: p95 under 800 ms at 20 concurrent users.

## What I would build once you decide
The `instrumentation.ts` hook with a redaction test, the k6 script, the restore-drill checklist, and the GitHub Action for the fallback backup. I cannot create the vendor accounts, enter secrets, or run the restore drill for you.

## Consequences
Free tiers cover the beta. The monitoring and Sentry events are a new place personal data could leak, hence the redaction rules above are part of the decision, not an afterthought.
