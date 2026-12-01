/** Interview preparation (Group 2 item 6). Question bank by role, rule-based answer feedback (not AI), prep checklists. */
import { practiceQuestions, type QuestionKind } from "@/lib/tools/interview-questions";

export type Track = "general" | "software" | "data" | "design" | "business";
export interface BankQuestion { id: string; track: Track; kind: QuestionKind; question: string; tip: string }

const T = (track: Track, id: string, kind: QuestionKind, question: string, tip: string): BankQuestion => ({ id, track, kind, question, tip });

export const QUESTION_BANK: BankQuestion[] = [
  ...practiceQuestions.map((q) => ({ ...q, track: "general" as const })),
  T("software", "sw-1", "Technical thinking", "Walk me through a bug you fixed. How did you find it?", "Say how you reproduced it, what you checked first, the fix, and how you made sure it stayed fixed."),
  T("software", "sw-2", "Technical thinking", "What happens when you type a web address and press Enter?", "Go step by step: DNS, connection, request, server, response, browser draws the page. Keep it simple."),
  T("software", "sw-3", "Behavioural", "Tell me about code you are proud of.", "Name the problem, one decision you made and why, and the result (speed, users, fewer bugs)."),
  T("software", "sw-4", "Teamwork", "How do you use Git when working with others?", "Branches, small commits, pull requests, reviews. Give one example of a merge conflict you solved."),
  T("data", "da-1", "Technical thinking", "How would you check if a dataset is clean enough to use?", "Missing values, duplicates, wrong types, outliers, and whether the numbers make sense to the business."),
  T("data", "da-2", "Technical thinking", "Explain the difference between correlation and causation with an example.", "Use a simple everyday example, then say how you would test cause (experiment, control group)."),
  T("data", "da-3", "Behavioural", "Tell me about an analysis that changed a decision.", "STAR. End with the decision and a number: what changed and by how much."),
  T("design", "de-1", "Behavioural", "Walk me through one project in your portfolio.", "Problem, who the users were, what you tried, what you learned from testing, the final design."),
  T("design", "de-2", "Teamwork", "How do you handle feedback on your design from a developer?", "Listen, ask what the limit is, offer options, and agree on what to ship first."),
  T("business", "bu-1", "Motivation", "Why do you want to work in sales or marketing?", "Link it to something you did: a college fest, a club, a small business. Show you like talking to people."),
  T("business", "bu-2", "Technical thinking", "How would you sell this pen to me?", "Ask questions first: what does the buyer need? Then link one feature to that need."),
];

export const TRACK_LABEL: Record<Track, string> = { general: "General", software: "Software", data: "Data", design: "Design", business: "Business" };
export const isBankQuestion = (id: unknown): id is string => typeof id === "string" && QUESTION_BANK.some((q) => q.id === id);

/** Which role track fits a listing: from its title first, then its category. */
export function trackFor(title: string, category?: string | null): Track {
  const t = `${title} ${category ?? ""}`.toLowerCase();
  if (/\b(data|analyst|analytics|machine learning|ml|ai|scientist|sql|bi)\b/.test(title.toLowerCase())) return "data";
  if (/\b(design|designer|ui|ux|figma|graphic)\b/.test(t)) return "design";
  if (/\b(developer|engineer|software|frontend|front-end|backend|back-end|full stack|full-stack|web|app|devops|qa|tester)\b/.test(t)) return "software";
  if (/\b(data|analyst|analytics)\b/.test(t)) return "data";
  if (/\b(sales|marketing|business|operations|hr|finance|account)\b/.test(t)) return "business";
  return "general";
}

export const WORDS_PER_MINUTE = 130;
export const MAX_ANSWER = 3000;

/** Trims each line, removes spaces before a new line and extra blank lines; at most 3000 characters. */
export function tidyAnswer(s: unknown): string {
  if (typeof s !== "string") return "";
  return s.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_ANSWER).trim();
}

export interface Feedback { words: number; seconds: number; good: string[]; improve: string[] }

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

/** Simple rules a mentor would use. Not AI: the same answer always gets the same feedback. */
export function answerFeedback(kind: QuestionKind, raw: string): Feedback {
  const text = tidyAnswer(raw);
  const lower = ` ${text.toLowerCase()} `;
  const words = text ? text.split(/\s+/).length : 0;
  const seconds = Math.round((words / WORDS_PER_MINUTE) * 60);
  const good: string[] = [];
  const improve: string[] = [];
  if (words === 0) return { words, seconds, good, improve: ["Write your answer, then read it out loud once."] };
  if (words < 40) improve.push("Too short: aim for 60-200 words (about 30-90 seconds).");
  else if (words > 250) improve.push("Too long: keep it under 2 minutes (about 250 words).");
  else good.push("Good length for a spoken answer.");

  if (kind === "Behavioural" || kind === "Teamwork") {
    const situation = /\b(when|during|in my|at my|last year|last semester|once)\b/.test(lower);
    const result = /\b(result|so that|led to|achieved|improved|reduced|increased|learned|learnt)\b|\d/.test(lower);
    if (situation) good.push("You set the scene (situation)."); else improve.push("Start with the situation: when and where it happened.");
    if (result) good.push("You end with a result."); else improve.push("End with the result: what changed, ideally with a number.");
    const i = count(lower, /\b(i|i'm|i've|my|me)\b/g), we = count(lower, /\b(we|we're|we've|our|us)\b/g);
    if (we > i) improve.push("Say more about what YOU did (“I”), not only the team (“we”).");
  }
  if (kind === "Technical thinking") {
    if (/\b(for example|e\.g\.|such as|for instance|like when)\b/.test(lower)) good.push("You give an example."); else improve.push("Add one concrete example.");
  }
  const fillers = count(lower, /\b(um+|uh+|basically|actually|you know|kind of|sort of)\b/g);
  if (fillers >= 3) improve.push(`Cut filler words (${fillers} found, like “basically” or “actually”).`);
  const cliches = ["hard worker", "hard-working", "team player", "perfectionist", "go-getter", "think outside the box"].filter((c) => lower.includes(c));
  if (cliches.length > 0) improve.push(`Replace “${cliches[0]}” with a short real example that shows it.`);
  if (/\b(their fault|his fault|her fault|they never|did nothing|useless)\b/.test(lower)) improve.push("Avoid blaming others; say what you did to fix things.");
  return { words, seconds, good, improve };
}

export type InterviewMode = "video" | "phone" | "onsite";
export interface ChecklistItem { id: string; label: string }

const COMMON: ChecklistItem[] = [
  { id: "research", label: "Read the company's About page and one recent update" },
  { id: "listing", label: "Re-read the listing and match 3 of your skills to it" },
  { id: "stories", label: "Prepare 2 short stories (STAR) about your projects" },
  { id: "questions", label: "Write 2 questions to ask them" },
  { id: "resume", label: "Keep your résumé open or printed" },
];
const BY_MODE: Record<InterviewMode, ChecklistItem[]> = {
  video: [
    { id: "link", label: "Open the meeting link once before the day" },
    { id: "av", label: "Test camera, microphone and internet" },
    { id: "room", label: "Find a quiet, well-lit place; charge your device" },
  ],
  phone: [
    { id: "signal", label: "Check you have good mobile signal" },
    { id: "quiet", label: "Find a quiet place and keep notes in front of you" },
  ],
  onsite: [
    { id: "route", label: "Plan the route; arrive 10 minutes early" },
    { id: "id", label: "Carry a photo ID and a printed résumé" },
  ],
};
export const checklistFor = (mode: InterviewMode): ChecklistItem[] => [...BY_MODE[mode], ...COMMON];

/** Keeps only ticks that exist on this checklist, once each. */
export function cleanTicks(mode: InterviewMode, ticks: unknown): string[] {
  const allowed = new Set(checklistFor(mode).map((c) => c.id));
  return Array.isArray(ticks) ? [...new Set(ticks.filter((t): t is string => typeof t === "string" && allowed.has(t)))] : [];
}

/** "Mon 1 Dec, 3:30 pm" in India time, whatever the server's time zone. */
export function istTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(d);
}
