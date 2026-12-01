/** College placement dashboards (Group 2 item 15). Pure helpers. */
export interface CollegeSummary { students: number; appliedStudents: number; applications: number; interviews: number; selected: number; active30: number }

export function readSummary(row: unknown): CollegeSummary {
  const r = (Array.isArray(row) ? row[0] : row) as Record<string, unknown> | undefined;
  const n = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0);
  return { students: n(r?.students), appliedStudents: n(r?.applied_students), applications: n(r?.applications), interviews: n(r?.interviews), selected: n(r?.selected), active30: n(r?.active_30_days) };
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((100 * a) / b) : 0);
/** Plain-language highlights for the placement office. */
export function highlights(s: CollegeSummary): string[] {
  if (s.students === 0) return ["No student has chosen to share their progress yet. Ask students to turn it on in Settings."];
  const out = [`${s.students} ${s.students === 1 ? "student shares" : "students share"} progress with you.`];
  out.push(`${pct(s.appliedStudents, s.students)}% of them have applied at least once; ${s.active30} applied in the last 30 days.`);
  if (s.applications > 0) out.push(`${s.interviews} interview${s.interviews === 1 ? "" : "s"} and ${s.selected} offer${s.selected === 1 ? "" : "s"} from ${s.applications} application${s.applications === 1 ? "" : "s"}.`);
  if (s.students - s.appliedStudents > 0) out.push(`${s.students - s.appliedStudents} ${s.students - s.appliedStudents === 1 ? "student has" : "students have"} not applied yet: a résumé workshop may help.`);
  return out;
}

export const COLLEGE_MESSAGES = {
  shared: "Done. Your college's placement office now sees your progress as numbers.",
  stopped: "You stopped sharing. Your college sees nothing from now on.",
  invalid: "Please choose a college from the list.",
  failed: "That did not work. Please try again.",
  added: "College added.",
  staffAdded: "Placement officer added.",
  staffMissing: "No StudoJob account uses that e-mail. Ask them to sign up first.",
  staffRemoved: "Placement officer removed.",
} as const;
export const collegeMessage = (code: unknown) => (typeof code === "string" && Object.hasOwn(COLLEGE_MESSAGES, code) ? COLLEGE_MESSAGES[code as keyof typeof COLLEGE_MESSAGES] : null);
