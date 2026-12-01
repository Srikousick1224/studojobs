/**
 * AI match explanations (Group 2 item 4). Pure helpers: WHAT is sent to the AI (as little as possible), the instructions,
 * and how the answer is cleaned before a student sees it. The plan's AI rules: the student agreed first, the student is told
 * AI was used, a human decides, nothing personal is sent, and every use is logged (migration 027).
 */
import { redact } from "@/lib/observability/error-event";

export const AI_MODEL = "claude-opus-5-5";
export const AI_LABEL = "Written by AI (Claude). It can be wrong. You decide where to apply.";
export const AI_DAILY_LIMIT = 10;

export interface AiJob { title: string; summary: string; skills: string[]; location: string; workMode: string; type: string; level: string }
export interface AiStudent { skills: string[]; city: string | null; stage: "graduated" | "final" | "studying" | null }
export interface AiInput { job: AiJob; student: AiStudent }

const short = (s: string, max: number) => redact(String(s ?? "").replace(/\s+/g, " ").trim()).slice(0, max);
const list = (l: string[], max: number) => [...new Set((l ?? []).map((s) => short(s, 40)).filter(Boolean))].slice(0, max);

/** Only what is needed: the listing's public text and skills, the student's skill names, city and study stage.
 *  Never a name, e-mail, phone, college, résumé or id. Contact details inside a listing summary are masked too. */
export function buildAiInput(job: AiJob, student: AiStudent): AiInput {
  return {
    job: { title: short(job.title, 150), summary: short(job.summary, 600), skills: list(job.skills, 20), location: short(job.location, 100), workMode: short(job.workMode, 20), type: short(job.type, 20), level: short(job.level, 20) },
    student: { skills: list(student.skills, 30), city: student.city ? short(student.city, 60) : null, stage: student.stage },
  };
}

export const SYSTEM_PROMPT = [
  "You help a student in India decide whether a job or internship listing on StudoJob is worth applying to.",
  "You get the listing and the student's skills, city and study stage as JSON. Use only those facts; do not invent anything about the company, pay or the student.",
  "Write at most 120 words in simple, friendly English that a first-year college student understands. No headings, no lists, no markdown.",
  "Say which of the student's skills fit, which listed skills they would need to learn, and one practical next step.",
  "Never promise that they will get the job, and never tell them to apply or not to apply: the student decides.",
].join(" ");

export function userPrompt(input: AiInput): string {
  return `Explain how well this listing matches this student.\n\n${JSON.stringify(input)}`;
}

/** Plain text only: markdown symbols removed, spaces tidied, at most 900 characters, ending at a full sentence when cut. */
export function cleanOutput(text: string): string {
  let t = String(text ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/(\*\*|__|\*|`)/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length > 900) {
    const cut = t.slice(0, 900);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    t = end > 200 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
  }
  return t;
}

export type AiOutcome = "ok" | "refused" | "error";
export interface AiResult { outcome: AiOutcome; text: string }

/** Messages a student sees. Never the raw error from the AI service. */
export const AI_MESSAGES = {
  off: "AI explanations are not switched on yet.",
  consent: "Please agree to AI explanations first.",
  limit: `You can ask for ${AI_DAILY_LIMIT} AI explanations a day. Try again tomorrow.`,
  refused: "The AI could not explain this one. The rule-based reasons above still apply.",
  error: "The AI service did not answer. Please try again later.",
  notLogged: "We could not record this AI use, so it is not shown (our rule: every AI answer is logged).",
  notFound: "That listing is no longer open.",
} as const;
