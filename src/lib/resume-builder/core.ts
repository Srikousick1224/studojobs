/** Résumé builder (Group 2 item 5). Pure rules, no AI: shape, pre-fill from the profile, and a checker. */
import { z } from "zod";

const text = (max: number) => z.string().max(max).default("");
const line = (max: number) => z.string().max(max);
/** Only https addresses become links (no javascript:, no http). Empty is allowed. */
export const safeLink = (v: string) => /^https:\/\/[^\s<>"']+$/i.test(v.trim());
const link = z.string().max(200).refine((v) => v === "" || safeLink(v), "Links must start with https://").default("");

const entry = z.object({
  title: text(100),
  org: text(120),
  start: text(20),
  end: text(20),
  bullets: z.array(line(240)).max(6).default([]),
});
const project = z.object({ name: text(100), link, bullets: z.array(line(240)).max(6).default([]) });
const education = z.object({ school: text(150), degree: text(150), start: text(20), end: text(20), score: text(40) });

export const resumeDraft = z.object({
  name: text(80),
  email: z.string().max(254).refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Check the e-mail address.").default(""),
  phone: z.string().max(20).refine((v) => v === "" || /^[0-9+()\- ]{7,20}$/.test(v), "Check the phone number.").default(""),
  location: text(100),
  headline: text(120),
  summary: text(600),
  links: z.array(link).max(4).default([]),
  education: z.array(education).max(4).default([]),
  experience: z.array(entry).max(6).default([]),
  projects: z.array(project).max(6).default([]),
  skills: z.array(line(40)).max(30).default([]),
  certifications: z.array(line(120)).max(10).default([]),
});
export type ResumeDraft = z.infer<typeof resumeDraft>;

export const EMPTY_DRAFT: ResumeDraft = resumeDraft.parse({});
export const MAX_DRAFT_BYTES = 32768;

/** Reads a stored draft. A bad field is dropped (made empty), never the whole draft. */
export function readDraft(stored: unknown): ResumeDraft {
  const whole = resumeDraft.safeParse(stored);
  if (whole.success) return whole.data;
  const src = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(resumeDraft.shape) as (keyof ResumeDraft)[]) {
    const one = resumeDraft.shape[key].safeParse(src[key]);
    if (one.success) out[key] = one.data;
  }
  return resumeDraft.parse(out);
}

export interface ProfileForResume {
  fullName: string;
  email: string;
  phone: string | null;
  headline: string | null;
  bio: string | null;
  college: string | null;
  degree: string | null;
  graduationYear: number | null;
  location: string | null;
  skills: string[];
}

/** A first draft from the profile. Fields that would break a rule (too long, bad phone) are left empty. */
export function draftFromProfile(p: ProfileForResume): ResumeDraft {
  return readDraft({
    name: p.fullName ?? "",
    email: p.email ?? "",
    phone: p.phone ?? "",
    location: p.location ?? "",
    headline: p.headline ?? "",
    summary: p.bio ?? "",
    education: p.college ? [{ school: p.college, degree: p.degree ?? "", start: "", end: p.graduationYear ? String(p.graduationYear) : "", score: "" }] : [],
    skills: [...new Set((p.skills ?? []).map((s) => s.trim()).filter(Boolean))].slice(0, 30),
  });
}

/** Tidies text the student typed: trims, drops empty bullets/skills/links and empty entries. */
export function tidyDraft(d: ResumeDraft): ResumeDraft {
  const t = (s: string) => s.replace(/[ \t]+/g, " ").trim();
  const list = (l: string[]) => l.map(t).filter(Boolean);
  return {
    ...d,
    name: t(d.name), email: t(d.email), phone: t(d.phone), location: t(d.location), headline: t(d.headline),
    summary: d.summary.split("\n").map(t).join("\n").trim(),
    links: list(d.links),
    education: d.education.map((e) => ({ school: t(e.school), degree: t(e.degree), start: t(e.start), end: t(e.end), score: t(e.score) })).filter((e) => e.school || e.degree),
    experience: d.experience.map((e) => ({ title: t(e.title), org: t(e.org), start: t(e.start), end: t(e.end), bullets: list(e.bullets) })).filter((e) => e.title || e.org),
    projects: d.projects.map((p) => ({ name: t(p.name), link: t(p.link), bullets: list(p.bullets) })).filter((p) => p.name),
    skills: list(d.skills).filter((s, i, all) => all.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i),
    certifications: list(d.certifications),
  };
}

const PERSONAL = /\b(date of birth|d\.?o\.?b\.?|religion|caste|marital status|married|unmarried|father'?s name|mother'?s name|nationality|gender)\b/i;
const VERBS = /^(built|made|created|designed|developed|led|managed|improved|reduced|increased|launched|wrote|tested|analy[sz]ed|automated|organi[sz]ed|taught|trained|fixed|deployed|implemented|researched|presented|won|cut|grew|planned|ran|set up|migrated|optimi[sz]ed|coordinated|mentored|delivered|added)\b/i;

export interface CheckResult {
  mustFix: string[];
  tips: string[];
  /** rough number of printed lines; about 55 fit on one A4 page */
  lines: number;
}

/** Rule-based checker, not AI. "Must fix" blocks nothing; it only tells the student what recruiters reject first. */
export function checkResume(raw: ResumeDraft): CheckResult {
  const d = tidyDraft(raw);
  const mustFix: string[] = [];
  const tips: string[] = [];
  if (!d.name) mustFix.push("Add your name.");
  if (!d.email || !d.phone) mustFix.push("Add both an e-mail address and a phone number.");
  if (d.education.length === 0) mustFix.push("Add your education.");
  if (d.projects.length + d.experience.length < 2) mustFix.push("Add at least 2 projects or internships.");
  const all = [d.headline, d.summary, ...d.experience.flatMap((e) => [e.title, e.org, ...e.bullets]), ...d.projects.flatMap((p) => [p.name, ...p.bullets]), ...d.certifications].join("\n");
  if (PERSONAL.test(all)) mustFix.push("Remove personal details such as date of birth, religion, caste, marital status or parents' names. Employers do not need them.");

  const bullets = [...d.experience.flatMap((e) => e.bullets), ...d.projects.flatMap((p) => p.bullets)];
  if (d.links.length === 0 && !d.projects.some((p) => p.link)) tips.push("Add a link to your GitHub, portfolio or LinkedIn (https://).");
  if (bullets.length > 0 && !bullets.some((b) => /\d/.test(b))) tips.push("Add a number to at least one bullet (users, %, time saved, marks).");
  const weak = bullets.filter((b) => !VERBS.test(b)).length;
  if (weak > 0) tips.push(`${weak} ${weak === 1 ? "bullet does" : "bullets do"} not start with an action word like “Built”, “Led” or “Improved”.`);
  if (d.skills.length < 5) tips.push("List at least 5 skills.");
  if (d.skills.length > 20) tips.push("Keep it to your best 20 skills.");
  if (!d.summary) tips.push("Add a 2-3 line summary at the top.");
  else if (d.summary.length > 400) tips.push("Shorten the summary to about 3 lines.");

  const lines = 4 + (d.summary ? Math.ceil(d.summary.length / 95) + 1 : 0)
    + d.education.length * 2 + 1
    + d.experience.reduce((n, e) => n + 1 + e.bullets.reduce((m, b) => m + Math.ceil(Math.max(1, b.length) / 95), 0), 0) + (d.experience.length ? 1 : 0)
    + d.projects.reduce((n, p) => n + 1 + p.bullets.reduce((m, b) => m + Math.ceil(Math.max(1, b.length) / 95), 0), 0) + (d.projects.length ? 1 : 0)
    + (d.skills.length ? 2 : 0) + (d.certifications.length ? 1 + d.certifications.length : 0);
  if (lines > 55) tips.push("This looks longer than one page. For a fresher, one page is best.");
  return { mustFix, tips, lines };
}

/** File name for "Save as PDF", e.g. "Asha_Rao_Resume". Letters and digits only. */
export function pdfFileName(name: string): string {
  const base = name.normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return `${base || "My"}_Resume`;
}

/** Bytes as the database measures them roughly (UTF-8 JSON). */
export const draftBytes = (d: ResumeDraft) => new TextEncoder().encode(JSON.stringify(d)).length;
