# ADR 0001 — One Next.js app on Vercel, one Supabase project; the app acts as the signed-in user

Status: accepted (from the Big Engineering Plan, section 4). Date: 2026-11-17.

## Decision
- Keep **one Next.js app**, organised by area (student, employer, admin, community, notifications). No microservices.
- Keep **Supabase** for sign-in, database and files.
- The app **never holds the service-role key**. Every query runs as the signed-in user, so Row Level Security decides what each person can read or change.
- **Two layers of safety:** the database is the wall (RLS, triggers); the app adds friendly messages and checks.

## Why
A team of one or two cannot run ten services. One deploy is easy to undo. If the app has a bug, the database rules still protect other people's data.

## What it costs
Heavy background work (emails in bulk, scoring) cannot run inside a request. That is a Stage 5 problem.

## What would make us change it
Several teams, or one part that needs far more power than the rest. A background job that must act for the whole system (Stage 5) would run separately with its own limited key, never inside the web app.
