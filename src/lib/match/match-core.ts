/**
 * "Matches your skills" (Group 2 item 2). Pure rules, no AI, no database: easy to test and easy to explain to a student.
 * Score 0-100 = skills 50 + city 20 + type of work 15 + stage of study 10 + work style 5.
 * A part we know nothing about (no city saved, no Settings row) is SKIPPED, never guessed: the score is then out of what is left.
 */

/** Decision F (2026-11-29): the first launch city. */
export const FIRST_CITY = "Bengaluru";

export type JobTypePref = "internship" | "full_time" | "part_time" | "freelance";
export type WorkModePref = "remote" | "hybrid" | "onsite";

export interface MatchStudent {
  skills: string[];
  location: string | null;
  preferredLocations: string[];
  graduationYear: number | null;
  /** null = no Settings row saved (or migration 012 missing): type and work style are skipped */
  prefs: { jobTypes: JobTypePref[]; workModes: WorkModePref[] } | null;
}
export interface MatchJob {
  id: string;
  skills: string[];
  location: string;
  type: "job" | "internship" | "freelance";
  employment: "full_time" | "part_time" | "contract";
  workMode: WorkModePref;
  level: "internship" | "entry" | "graduate" | "junior";
  publishedAt: string | null;
}
export interface MatchResult {
  jobId: string;
  score: number;
  matched: string[];
  missing: string[];
  reasons: string[];
}

export const WEIGHTS = { skills: 50, city: 20, type: 15, stage: 10, mode: 5 } as const;

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** Other names people type for the same city. Keys are the names we show. */
const CITY_ALIASES: Record<string, string[]> = {
  Bengaluru: ["bengaluru", "bangalore", "bengalooru", "blr"],
  Chennai: ["chennai", "madras"],
  Mumbai: ["mumbai", "bombay"],
  Kolkata: ["kolkata", "calcutta"],
  Delhi: ["delhi", "new delhi"],
  Gurugram: ["gurugram", "gurgaon"],
  Hyderabad: ["hyderabad"],
  Pune: ["pune"],
  Noida: ["noida"],
  Kochi: ["kochi", "cochin"],
  Coimbatore: ["coimbatore", "kovai"],
};

/** Cities named in free text. Whole place names only: "Navi Mumbai" is not Mumbai, "New Delhi" is Delhi. */
export function citiesIn(text: string | null | undefined): string[] {
  if (!text) return [];
  const parts = norm(text).split(/[,/;|()\-–]+| or | and /).map((p) => p.trim()).filter(Boolean);
  const out = new Set<string>();
  for (const part of parts) {
    for (const [city, names] of Object.entries(CITY_ALIASES)) if (names.includes(part)) out.add(city);
  }
  return [...out];
}

/** Stage of study from the graduation year: "graduated", "final" (this or next year) or "studying". null when unknown. */
export function studyStage(graduationYear: number | null, nowYear: number): "graduated" | "final" | "studying" | null {
  if (!graduationYear || !Number.isInteger(graduationYear)) return null;
  if (graduationYear < nowYear) return "graduated";
  if (graduationYear <= nowYear + 1) return "final";
  return "studying";
}

const STAGE_FITS: Record<"graduated" | "final" | "studying", MatchJob["level"][]> = {
  graduated: ["entry", "graduate", "junior"],
  final: ["internship", "entry", "graduate"],
  studying: ["internship"],
};
const STAGE_TEXT = { graduated: "graduates", final: "final-year students", studying: "students still studying" } as const;

function jobTypeMatches(pref: JobTypePref, job: MatchJob): boolean {
  if (pref === "internship") return job.type === "internship";
  if (pref === "freelance") return job.type === "freelance";
  if (pref === "full_time") return job.type === "job" && job.employment === "full_time";
  return job.employment === "part_time";
}
const TYPE_TEXT: Record<JobTypePref, string> = { internship: "Internship", full_time: "Full-time job", part_time: "Part-time", freelance: "Freelance" };
const MODE_TEXT: Record<WorkModePref, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };

export function scoreMatch(student: MatchStudent, job: MatchJob, nowYear: number): MatchResult | null {
  const mine = new Map(student.skills.map((s) => [norm(s), s] as const));
  const jobSkills = [...new Map(job.skills.map((s) => [norm(s), s] as const)).entries()];
  if (jobSkills.length === 0) return null;
  const matched = jobSkills.filter(([k]) => mine.has(k)).map(([, v]) => v);
  if (matched.length === 0) return null; // only listings that share at least one skill
  const missing = jobSkills.filter(([k]) => !mine.has(k)).map(([, v]) => v);

  let earned = (WEIGHTS.skills * matched.length) / jobSkills.length;
  let possible: number = WEIGHTS.skills;
  const reasons = [`You have ${matched.length} of ${jobSkills.length} skills it asks for: ${matched.join(", ")}.`];

  const myCities = new Set([...citiesIn(student.location), ...student.preferredLocations.flatMap((l) => citiesIn(l))]);
  if (job.workMode === "remote") {
    possible += WEIGHTS.city; earned += WEIGHTS.city;
    reasons.push("Remote: you can work from anywhere.");
  } else if (myCities.size > 0) {
    possible += WEIGHTS.city;
    const hit = citiesIn(job.location).find((c) => myCities.has(c));
    if (hit) { earned += WEIGHTS.city; reasons.push(`In ${hit}, a city on your profile.`); }
  }

  if (student.prefs && student.prefs.jobTypes.length > 0) {
    possible += WEIGHTS.type;
    const hit = student.prefs.jobTypes.find((p) => jobTypeMatches(p, job));
    if (hit) { earned += WEIGHTS.type; reasons.push(`${TYPE_TEXT[hit]}, a type of work you chose in Settings.`); }
  }

  const stage = studyStage(student.graduationYear, nowYear);
  if (stage) {
    possible += WEIGHTS.stage;
    if (STAGE_FITS[stage].includes(job.level)) { earned += WEIGHTS.stage; reasons.push(`Suits ${STAGE_TEXT[stage]}, like you.`); }
  }

  if (student.prefs && student.prefs.workModes.length > 0) {
    possible += WEIGHTS.mode;
    if (student.prefs.workModes.includes(job.workMode)) { earned += WEIGHTS.mode; reasons.push(`${MODE_TEXT[job.workMode]}, a work style you chose.`); }
  }

  return { jobId: job.id, score: Math.round((100 * earned) / possible), matched, missing, reasons };
}

/** Best first; ties go to the newer listing, then the id, so the order never jumps between page loads. */
export function rankMatches(student: MatchStudent, jobs: MatchJob[], nowYear: number, limit = 4): MatchResult[] {
  const published = new Map(jobs.map((j) => [j.id, j.publishedAt ? Date.parse(j.publishedAt) || 0 : 0] as const));
  return jobs
    .flatMap((j) => { const r = scoreMatch(student, j, nowYear); return r ? [r] : []; })
    .sort((a, b) => b.score - a.score || (published.get(b.jobId) ?? 0) - (published.get(a.jobId) ?? 0) || (a.jobId < b.jobId ? -1 : a.jobId > b.jobId ? 1 : 0))
    .slice(0, Math.max(0, limit));
}

export const MATCH_DISCLAIMER = "Picked by simple rules from your profile and Settings, not by AI. You decide where to apply.";
