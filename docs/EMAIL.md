# E-mail (migration 024) — how to switch it on

Until decision E (domain + sender) the worker uses the **console driver**: it only writes a masked line in the server log. Nothing is sent.

Steps for Harish (staging first, one at a time):
1. Apply migration 024 on staging (after 009-023). Needs your approval.
2. Make two long random strings on your own computer (PowerShell): `[Convert]::ToBase64String((1..48 | % { Get-Random -Max 256 }) -as [byte[]])`. One is `EMAIL_WORKER_TOKEN`, the other `CRON_SECRET`. Do not paste them into any chat.
3. In the Supabase SQL editor (staging), store only the HASH of the worker token: `insert into private.app_secrets (name, sha256_hex) values ('email_worker', encode(sha256(convert_to('PASTE_TOKEN_HERE','UTF8')),'hex'));` then clear the editor.
4. In Vercel (staging) add server-only variables: `EMAIL_WORKER_TOKEN`, `CRON_SECRET`. Leave `EMAIL_DRIVER` empty (console).
5. Choose who calls `/api/cron/email` every 10 minutes with the header `Authorization: Bearer CRON_SECRET` (your decision; no GitHub workflow, because this project keeps every secret out of GitHub Actions): an uptime/cron service you trust, or Supabase `pg_cron` + `pg_net` (a live database change: approval first).
6. After decision E: verify the domain in Resend, then set `EMAIL_DRIVER=resend`, `RESEND_API_KEY`, `EMAIL_FROM="StudoJob <hello@your-domain>"`.

People control e-mails with the same switches as in-app notifications (Settings → Notifications). Suspended accounts get none. Each e-mail says how to turn them off.
