/** Links to other hiring tools (Group 2 item 14): CSV for spreadsheets/ATS imports, .ics for any calendar. Pure helpers. */

/** One CSV cell. Quotes when needed; a cell that starts like a formula gets a leading ' so Excel/Sheets never runs it. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV with a header row and Windows line ends (opens cleanly in Excel). The BOM makes Excel read Tamil/Hindi names correctly. */
export function toCsv(header: string[], rows: unknown[][]): string {
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export interface ApplicantForCsv {
  appliedAt: string; jobTitle: string; studentName: string; status: string;
  college: string | null; degree: string | null; graduationYear: number | null; headline: string | null; coverNote: string | null;
}
export const APPLICANT_CSV_HEADER = ["Applied on (India)", "Role", "Candidate", "Status", "College", "Degree", "Graduation year", "Headline", "Cover note"];

const istDate = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10); };

export function applicantsCsv(rows: ApplicantForCsv[], statusLabel: (s: string) => string): string {
  return toCsv(APPLICANT_CSV_HEADER, rows.map((a) => [istDate(a.appliedAt), a.jobTitle, a.studentName, statusLabel(a.status), a.college, a.degree, a.graduationYear, a.headline, a.coverNote]));
}

/** "studojob-applicants-2026-11-29.csv" */
export const csvFileName = (now: Date) => `studojob-applicants-${istDate(now.toISOString())}.csv`;

// ---------- calendar ----------
export interface InterviewForIcs { id: string; scheduledAt: string; durationMinutes: number; mode: "video" | "phone" | "onsite"; meetingLink: string | null; location: string | null; title: string; company: string }

/** Text escaping from RFC 5545: backslash, semicolon, comma and new lines. */
export const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Lines longer than 75 bytes are folded (continued on the next line with a space). */
function fold(line: string): string {
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > 74) { out.push(cur); cur = " " + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n");
}

export function interviewIcs(i: InterviewForIcs, site: string, now = new Date()): string | null {
  const start = new Date(i.scheduledAt);
  if (Number.isNaN(start.getTime()) || !(i.durationMinutes > 0)) return null;
  const end = new Date(start.getTime() + i.durationMinutes * 60_000);
  const link = i.meetingLink && /^https:\/\//i.test(i.meetingLink) ? i.meetingLink : null;
  const where = i.mode === "onsite" ? i.location ?? "" : link ?? (i.mode === "phone" ? "Phone call" : "Video call");
  const desc = [`${i.mode === "video" ? "Video" : i.mode === "phone" ? "Phone" : "On-site"} interview via StudoJob.`, link ? `Join: ${link}` : "", `Details: ${site.replace(/\/+$/, "")}/student/interview-prep`].filter(Boolean).join("\n");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//StudoJob//Interviews//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${i.id}@studojob`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(end)}`,
    `SUMMARY:${icsText(`Interview: ${i.title}${i.company ? ` at ${i.company}` : ""}`)}`,
    `LOCATION:${icsText(where)}`,
    `DESCRIPTION:${icsText(desc)}`,
    ...(link ? [`URL:${link}`] : []),
    "BEGIN:VALARM", "TRIGGER:-PT30M", "ACTION:DISPLAY", "DESCRIPTION:Interview in 30 minutes", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
