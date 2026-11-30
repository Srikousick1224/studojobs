# ADR 0005 — Email notifications

Status: **proposed**, blocked on decision **E** (sender and domain). Date: 2026-11-21.

## Context
Notices are in the app only (ADR 0003). A student can miss an interview invitation. Sign-up confirmation and password reset are already sent by Supabase Auth; this ADR is about StudoJob's own emails (interview invite, status change, new applicant digest, listing approved or rejected, account deletion receipt).

## Decision proposed
- **Provider:** Resend (free tier covers the beta), sending from a domain you own, with SPF, DKIM and DMARC set up. Without your own domain, mail from a shared address lands in spam and looks like a scam, which is exactly what this product fights.
- **Pattern:** an *outbox* table. The server writes a row ("send template X to user Y") in the same transaction as the event; a small worker (Vercel Cron, every minute) sends pending rows, records success or failure, retries with back-off, and never sends twice. This keeps a slow or failing provider from breaking the app.
- **Preferences:** every non-essential email has an unsubscribe link and a switch in Settings (the settings page already stores notification preferences). Essential ones (security, deletion receipt) cannot be switched off.
- **Content:** plain, short, no tracking pixels, student's name only, never the resume.
- **Abstraction:** `src/lib/email/` with `sendEmail()` behind an interface and a `console` driver for local and staging, so tests never send real mail.

## Why not send directly from the server action
A provider outage would fail the student's action, a retry could double-send, and there would be no record of what was sent.

## What I would build once E is answered
Migration (outbox table, RLS: nobody can read it from the browser), driver interface + Resend driver + console driver, templates with tests (snapshot of each email, no secrets, unsubscribe link present), cron route protected by a secret header, and a staging checklist item: send one real email to yourself and check it is not in spam.

## Risks
Deliverability needs the DNS records right; bounces and complaints must be handled (stop sending to an address that bounced). Needs the domain first.
