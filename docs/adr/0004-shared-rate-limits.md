# ADR 0004 — Shared rate limits

Status: **proposed** (needs your OK; no vendor account needed for option 1). Date: 2026-11-21.

## Context
`src/lib/security/rate-limit.ts` counts requests in the memory of one server. On Vercel, several instances run at once and each starts empty, so the limit is a speed bump, not a wall (ADR 0003). It is used in 7 places: report a listing, resume upload, settings changes, account deletion, data export, interview actions, job actions. Database triggers already cap reports (10/day) and rows per student, so the worst abuse stops there anyway.

## Options
1. **A Postgres counter** (a small table plus one atomic `private.rate_hit(key, max, window)` function, called from the server). No new vendor, no new secret, works on staging and production the same way. Cost: one extra database call per limited action. These actions are rare, so this is fine for the beta.
2. **Upstash Redis** (or Vercel KV). Fastest, designed for this, but a new account, a new secret to protect, and a new thing to monitor.
3. **Vercel WAF rate limiting.** Good for blunt per-IP limits at the edge; cannot express "per signed-in user per action", so it complements rather than replaces 1 or 2.

## Recommendation
Option 1 for the beta, option 3 added for per-IP flood protection on `/login`, `/register` and the API routes, and revisit option 2 only if the counter shows up in slow-query logs.

## What I would build once you say yes
- Proposed migration `…_shared_rate_limits.sql` + `ROLLBACK_…` + a PGlite test (window reset, limit reached, two parallel callers cannot both pass the last slot, old rows cleaned up, the function is not callable by anonymous users).
- `rateLimit()` becomes `await rateLimit()` with the same result shape; the 7 call sites change by one word each. The in-memory version stays as the fallback if the database call fails (fail-open for logged-in students, fail-closed for sign-in).
- A contract test that any future store (Redis included) must pass.

## What I need from you
A yes or no. Nothing is applied to a real database without your explicit approval.

## Consequences
Limits become real across servers. Adds a small write load. If the database is down, limits fall back to per-server memory, which is today's behaviour.
