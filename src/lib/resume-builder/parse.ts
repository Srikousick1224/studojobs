/**
 * Opt-in résumé parsing (Group 2 item 3). The student PASTES the text of an old résumé; these rules (not AI) pick out
 * contact details, links, skills and sections. It runs in the student's own browser: the text is never uploaded or stored.
 * It only fills EMPTY fields of the builder, so nothing the student already typed is overwritten.
 */
import { readDraft, safeLink, type ResumeDraft } from "./core";

export const MAX_PASTE = 20_000;

const SECTION: [keyof Pick<ResumeDraft, "summary" | "education" | "experience" | "projects" | "skills" | "certifications">, RegExp][] = [
  ["summary", /^(summary|profile|objective|about me|career objective)\b/i],
  ["education", /^(education|academic|academics|qualifications?)\b/i],
  ["experience", /^(experience|work experience|internships?|employment)\b/i],
  ["projects", /^(projects?|academic projects?)\b/i],
  ["skills", /^(skills|technical skills|key skills|tools)\b/i],
  ["certifications", /^(certifications?|certificates?|courses)\b/i],
];
const BULLET = /^[\s•·▪●◦*\-–—>]+/;
const clean = (l: string) => l.replace(BULLET, "").replace(/\s+/g, " ").trim();

export function parseResumeText(raw: string, knownSkills: string[] = []): ResumeDraft {
  const text = String(raw ?? "").slice(0, MAX_PASTE).replace(/\r\n?/g, "\n");
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? "";
  const phone = (text.match(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b|\+\d{1,3}[\s-]?\d[\d\s-]{7,14}\d/)?.[0] ?? "").replace(/\s{2,}/g, " ").trim();
  const links = [...new Set((text.match(/https?:\/\/[^\s<>"'),]+|(?:www\.)?(?:github\.com|linkedin\.com\/in|gitlab\.com)\/[^\s<>"'),]+/gi) ?? [])
    .map((l) => (l.startsWith("http") ? l : `https://${l}`).replace(/^http:\/\//i, "https://").replace(/[.;]+$/, "")))].filter(safeLink).slice(0, 4);

  // The name: the first short line with only letters, spaces and dots, before any section heading.
  const first = lines.find((l) => !SECTION.some(([, re]) => re.test(l)));
  const name = first && /^[\p{L}][\p{L} .'-]{1,60}$/u.test(first) && first.split(" ").length <= 5 ? first : "";

  // Split into sections by their headings ("Education", "Projects:" ...).
  const sections: Record<string, string[]> = {};
  let current: string | null = null;
  for (const l of lines) {
    // A heading is a short line ("Education"), or a heading word followed by ":" and content of any length ("Skills: Python, SQL, ...").
    const head = SECTION.find(([, re]) => re.test(l.replace(/[:\-–]+$/, "")) && (l.length <= 40 || new RegExp(`${re.source}\\s*:`, "i").test(l)));
    if (head) { current = head[0]; sections[current] = []; const rest = l.replace(head[1], "").replace(/^[\s:\-–]+/, ""); if (rest) sections[current].push(rest); continue; }
    if (current) sections[current].push(l);
  }

  const skillWords = (sections.skills ?? []).join(", ").split(/[,|•·;\/]+/).map(clean).filter((s) => s && s.length <= 40);
  const known = new Map(knownSkills.map((s) => [s.toLowerCase(), s] as const));
  const lower = ` ${text.toLowerCase()} `;
  const fromKnown = knownSkills.filter((s) => s.length >= 2 && new RegExp(`(^|[^a-z0-9+#.])${s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9+#])`).test(lower));
  const skills = [...new Map([...skillWords, ...fromKnown].map((s) => [s.toLowerCase(), known.get(s.toLowerCase()) ?? s] as const)).values()].slice(0, 30);

  const entries = (key: string) => {
    const out: { head: string; bullets: string[] }[] = [];
    for (const l of sections[key] ?? []) {
      if (BULLET.test(l) && out.length) out[out.length - 1].bullets.push(clean(l).slice(0, 240));
      else out.push({ head: clean(l), bullets: [] });
    }
    return out.slice(0, 6);
  };
  const years = (s: string) => s.match(/\b(19|20)\d{2}\b/g) ?? [];
  const education = entries("education").slice(0, 4).map((e) => {
    const y = years(e.head);
    const [school, degree = ""] = e.head.replace(/\(?\b(19|20)\d{2}\b\s*[-–to]*\s*(\b(19|20)\d{2}\b|present)?\)?/gi, "").split(/\s[|,–-]\s|,\s/);
    return { school: (school ?? "").trim().slice(0, 150), degree: degree.trim().slice(0, 150), start: y.length > 1 ? y[0] : "", end: y.at(-1) ?? "", score: (e.head.match(/\b(cgpa|gpa|percentage)\s*[:\-]?\s*[\d.]+%?|\b\d{1,2}(\.\d{1,2})?\s*(cgpa|%)/i)?.[0] ?? "").slice(0, 40) };
  });
  const experience = entries("experience").map((e) => {
    const [title, org = ""] = e.head.split(/\s(?:at|@|\||–|-)\s/);
    const y = years(e.head);
    return { title: title.replace(/\(.*\)$/, "").trim().slice(0, 100), org: org.replace(/\(.*\)$/, "").trim().slice(0, 120), start: y[0] ?? "", end: y[1] ?? "", bullets: e.bullets.slice(0, 6) };
  });
  const projects = entries("projects").map((e) => {
    const link = e.head.match(/https:\/\/\S+/)?.[0] ?? "";
    return { name: e.head.replace(/https?:\/\/\S+/, "").replace(/[\s|:–-]+$/, "").trim().slice(0, 100), link: safeLink(link) ? link : "", bullets: e.bullets.slice(0, 6) };
  });

  return readDraft({
    name, email, phone, links,
    summary: (sections.summary ?? []).join(" ").slice(0, 600),
    education, experience, projects, skills,
    certifications: (sections.certifications ?? []).map(clean).filter(Boolean).slice(0, 10).map((c) => c.slice(0, 120)),
  });
}

/** Fills only what is empty in `current`; lists are filled only when the current list is empty. */
export function fillEmpty(current: ResumeDraft, found: ResumeDraft): { draft: ResumeDraft; filled: string[] } {
  const filled: string[] = [];
  const out = { ...current };
  for (const k of ["name", "email", "phone", "location", "headline", "summary"] as const) if (!current[k].trim() && found[k]) { out[k] = found[k]; filled.push(k); }
  for (const k of ["links", "education", "experience", "projects", "skills", "certifications"] as const) {
    if (current[k].length === 0 && found[k].length > 0) { (out as Record<string, unknown>)[k] = found[k]; filled.push(k); }
  }
  return { draft: out, filled };
}
