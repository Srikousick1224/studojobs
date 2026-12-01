# ADR 0002 — Listing approval by a database function; resumes in a private bucket

Status: accepted; migration 009 is written and PGlite-tested, **not yet applied to any real project**. Date: 2026-11-17.

## Decisions
1. An admin approves the **exact version** of a listing they read, through `approve_job()` (migration 009). If the owner edits after review, the approval no longer matches and the listing returns to review.
2. Resumes live in a **private** Storage bucket. Employers open them through **5-minute signed links**, and only for students who applied to that employer's listing.
3. A listing may never ask a student for money (moderation rule, and a reason to reject).

## Why
An owner must not be able to change the text after review and keep the approval. A resume must never be a public web address.

## Costs / risks accepted
Anyone holding the service-role key or a direct database connection can approve listings. A verified company's first publish from draft skips the queue (existing business rule).

## Change if
Review needs more steps: extend the function rather than adding app code. Sharing resumes with a third party needs the student's clear consent first.
