/** E-mail (Group 1 item 22). Pure helpers: build the message, mask addresses for logs, pick the driver. */

export interface OutboxRow { id: number; email: string; full_name: string | null; subject: string; body: string; link: string | null }
export interface Message { to: string; subject: string; text: string; html: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Builds a plain and an HTML e-mail. The link is always on our own site; the footer says how to turn e-mails off. */
export function buildMessage(row: OutboxRow, siteUrl: string): Message {
  const base = siteUrl.replace(/\/+$/, "");
  const link = row.link && row.link.startsWith("/") && !row.link.startsWith("//") ? `${base}${row.link}` : `${base}/`;
  const name = (row.full_name ?? "").trim().split(/\s+/)[0] || "there";
  const settings = `${base}/settings`;
  const text = `Hi ${name},\n\n${row.subject}\n${row.body ? `\n${row.body}\n` : ""}\nOpen StudoJob: ${link}\n\n—\nYou get this because of your StudoJob notification settings. Turn e-mails off: ${settings}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f1d2b;max-width:520px">
<p>Hi ${esc(name)},</p><p style="font-weight:bold">${esc(row.subject)}</p>${row.body ? `<p>${esc(row.body)}</p>` : ""}
<p><a href="${esc(link)}" style="display:inline-block;background:#6d4aff;color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none">Open StudoJob</a></p>
<p style="font-size:12px;color:#6b6880">You get this because of your StudoJob notification settings. <a href="${esc(settings)}">Turn e-mails off</a>.</p></div>`;
  return { to: row.email, subject: `${row.subject} · StudoJob`.slice(0, 160), text, html };
}

/** "asha.rao@gmail.com" → "a***@gmail.com" (for logs). */
export function maskEmail(e: string): string {
  const [user, domain] = e.split("@");
  return domain ? `${user.slice(0, 1)}***@${domain}` : "***";
}

export type DriverName = "console" | "resend";
/** "resend" only when everything it needs is set; otherwise the safe console driver. */
export function pickDriver(env: Record<string, string | undefined>): DriverName {
  return env.EMAIL_DRIVER === "resend" && !!env.RESEND_API_KEY && !!env.EMAIL_FROM ? "resend" : "console";
}

/** The cron caller must send "Authorization: Bearer <CRON_SECRET>". Constant-time compare; a missing or short secret refuses all. */
export function cronAllowed(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !header) return false;
  const expected = `Bearer ${secret}`;
  if (header.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= header.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
