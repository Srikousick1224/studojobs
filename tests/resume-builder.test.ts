import { test } from "node:test";
import assert from "node:assert/strict";
import { checkResume, draftBytes, draftFromProfile, EMPTY_DRAFT, pdfFileName, readDraft, resumeDraft, safeLink, tidyDraft, type ResumeDraft } from "../src/lib/resume-builder/core";

const good = (): ResumeDraft => ({
  ...EMPTY_DRAFT,
  name: "Asha Rao", email: "asha@example.com", phone: "+91 98765 43210", location: "Bengaluru",
  summary: "Final-year AI student who builds small web apps.",
  links: ["https://github.com/asha"],
  education: [{ school: "PSG Tech", degree: "B.Tech AI", start: "2023", end: "2027", score: "8.6" }],
  experience: [{ title: "Intern", org: "Acme", start: "May 2026", end: "Jul 2026", bullets: ["Built a dashboard used by 40 staff"] }],
  projects: [{ name: "StudyBot", link: "", bullets: ["Developed a chatbot that answers 200 FAQs"] }],
  skills: ["Python", "SQL", "React", "Git", "Pandas"],
});

test("only https links are allowed", () => {
  assert.equal(safeLink("https://github.com/a"), true);
  for (const bad of ["http://x.com", "javascript:alert(1)", "https://a b", "ftp://x", "https://x\"onmouseover=1", ""]) assert.equal(safeLink(bad), false, bad);
  assert.equal(resumeDraft.safeParse({ links: ["javascript:alert(1)"] }).success, false);
  assert.equal(resumeDraft.safeParse({ projects: [{ name: "x", link: "http://x.com" }] }).success, false);
});

test("readDraft keeps the good fields and drops only the bad ones", () => {
  const d = readDraft({ name: "Asha", phone: "call me maybe", skills: ["Python"], links: ["javascript:x"] });
  assert.equal(d.name, "Asha");
  assert.equal(d.phone, "");
  assert.deepEqual(d.skills, ["Python"]);
  assert.deepEqual(d.links, []);
  assert.deepEqual(readDraft(null), EMPTY_DRAFT);
  assert.deepEqual(readDraft("junk"), EMPTY_DRAFT);
});

test("draftFromProfile pre-fills name, contact, education and skills; a bad phone is left empty", () => {
  const d = draftFromProfile({ fullName: "Asha", email: "a@b.co", phone: "12", headline: "AI student", bio: "Hi", college: "PSG Tech", degree: "B.Tech", graduationYear: 2027, location: "Bengaluru", skills: ["Python", " Python ", "SQL"] });
  assert.equal(d.name, "Asha");
  assert.equal(d.phone, "");
  assert.deepEqual(d.education, [{ school: "PSG Tech", degree: "B.Tech", start: "", end: "2027", score: "" }]);
  assert.deepEqual(d.skills, ["Python", "SQL"]);
  assert.deepEqual(draftFromProfile({ fullName: "", email: "", phone: null, headline: null, bio: null, college: null, degree: null, graduationYear: null, location: null, skills: [] }).education, []);
});

test("tidyDraft trims, drops empty bullets, skills and entries, and removes duplicate skills", () => {
  const d = tidyDraft({ ...EMPTY_DRAFT, name: "  Asha   Rao ", skills: ["Python", "python", " ", "SQL"], projects: [{ name: "", link: "", bullets: ["x"] }, { name: "Bot", link: "", bullets: ["  a  ", ""] }] });
  assert.equal(d.name, "Asha Rao");
  assert.deepEqual(d.skills, ["Python", "SQL"], "first spelling kept");
  assert.deepEqual(d.projects, [{ name: "Bot", link: "", bullets: ["a"] }]);
});

test("a complete résumé has nothing to fix and no tips", () => {
  const r = checkResume(good());
  assert.deepEqual(r.mustFix, []);
  assert.deepEqual(r.tips, []);
  assert.ok(r.lines < 55);
});

test("must-fix rules: name, both contacts, education, 2 projects or internships", () => {
  const r = checkResume({ ...EMPTY_DRAFT, email: "a@b.co" });
  assert.equal(r.mustFix.length, 4);
  assert.ok(checkResume({ ...good(), phone: "" }).mustFix.some((m) => /phone/.test(m)));
  assert.ok(checkResume({ ...good(), experience: [] }).mustFix.some((m) => /2 projects/.test(m)));
  assert.ok(checkResume({ ...good(), education: [{ school: " ", degree: "", start: "", end: "", score: "" }] }).mustFix.some((m) => /education/.test(m)), "an empty education entry does not count");
});

test("personal details are flagged wherever they are typed", () => {
  for (const t of ["Date of birth: 1 Jan 2004", "DOB 01/01/2004", "Religion: Hindu", "Marital status: single", "Father's name: R. Rao"]) {
    assert.ok(checkResume({ ...good(), summary: t }).mustFix.some((m) => /personal details/.test(m)), t);
  }
  assert.ok(checkResume({ ...good(), projects: [{ name: "Bot", link: "", bullets: ["Gender: F"] }] }).mustFix.some((m) => /personal/.test(m)));
  assert.equal(checkResume({ ...good(), summary: "I love doubling down on bugs" }).mustFix.length, 0, "no false alarm on ordinary words");
});

test("tips: links, numbers, action words, skill count, summary length, one page", () => {
  assert.ok(checkResume({ ...good(), links: [] }).tips.some((t) => /GitHub/.test(t)));
  assert.equal(checkResume({ ...good(), links: [], projects: [{ name: "Bot", link: "https://bot.app", bullets: ["Built 1 bot"] }] }).tips.some((t) => /GitHub/.test(t)), false, "a project link counts");
  assert.ok(checkResume({ ...good(), experience: [{ title: "Intern", org: "A", start: "", end: "", bullets: ["Built a dashboard"] }], projects: [{ name: "B", link: "", bullets: ["Made a bot"] }] }).tips.some((t) => /number/.test(t)));
  assert.ok(checkResume({ ...good(), projects: [{ name: "B", link: "", bullets: ["Responsible for 3 pages"] }] }).tips.some((t) => /1 bullet does not start/.test(t)));
  assert.ok(checkResume({ ...good(), skills: ["A", "B"] }).tips.some((t) => /at least 5/.test(t)));
  assert.ok(checkResume({ ...good(), skills: Array.from({ length: 21 }, (_, i) => `S${i}`) }).tips.some((t) => /best 20/.test(t)));
  assert.ok(checkResume({ ...good(), summary: "" }).tips.some((t) => /summary/.test(t)));
  assert.ok(checkResume({ ...good(), summary: "x".repeat(401) }).tips.some((t) => /Shorten/.test(t)));
  const long = { ...good(), experience: Array.from({ length: 6 }, () => ({ title: "Intern", org: "A", start: "", end: "", bullets: Array.from({ length: 6 }, () => "Built " + "x".repeat(200) + " 1") })) };
  assert.ok(checkResume(long).tips.some((t) => /one page/.test(t)));
});

test("pdfFileName uses letters and digits only", () => {
  assert.equal(pdfFileName("Asha Rao"), "Asha_Rao_Resume");
  assert.equal(pdfFileName("  ../../etc  "), "etc_Resume");
  assert.equal(pdfFileName(""), "My_Resume");
  assert.equal(pdfFileName("ஆஷா ராவ்").endsWith("_Resume"), true);
});

test("limits: at most 4 links, 6 projects, 30 skills, 600-character summary", () => {
  assert.equal(resumeDraft.safeParse({ links: Array(5).fill("https://a.b") }).success, false);
  assert.equal(resumeDraft.safeParse({ projects: Array(7).fill({ name: "x" }) }).success, false);
  assert.equal(resumeDraft.safeParse({ skills: Array(31).fill("x") }).success, false);
  assert.equal(resumeDraft.safeParse({ summary: "x".repeat(601) }).success, false);
  assert.ok(draftBytes(good()) < 32768);
});
