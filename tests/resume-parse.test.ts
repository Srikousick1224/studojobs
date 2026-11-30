import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_DRAFT } from "../src/lib/resume-builder/core";
import { fillEmpty, MAX_PASTE, parseResumeText } from "../src/lib/resume-builder/parse";

const SAMPLE = `Asha Rao
asha.rao@example.com | +91 98765 43210 | github.com/asharao | https://www.linkedin.com/in/asharao
Bengaluru

Summary
Final-year AI student who builds small web apps.

Education
PSG College of Technology, B.Tech Artificial Intelligence (2023 - 2027) CGPA 8.6
Velammal School, Class XII 2023

Experience
Web Intern at Acme Labs (2026)
• Built a dashboard used by 40 staff
• Cut page load time by 30%

Projects
StudyBot https://studybot.example.app
- Developed a chatbot that answers 200 FAQs
Expense Tracker
- Made a React app with charts

Skills: Python, SQL, React, Git / Docker

Certifications
AWS Cloud Practitioner
`;

test("contact details and https links (github/linkedin get https://)", () => {
  const d = parseResumeText(SAMPLE);
  assert.equal(d.name, "Asha Rao");
  assert.equal(d.email, "asha.rao@example.com");
  assert.equal(d.phone, "+91 98765 43210");
  assert.deepEqual(d.links, ["https://github.com/asharao", "https://www.linkedin.com/in/asharao", "https://studybot.example.app"]);
});

test("sections: summary, education with years and score, experience, projects with bullets", () => {
  const d = parseResumeText(SAMPLE);
  assert.equal(d.summary, "Final-year AI student who builds small web apps.");
  assert.equal(d.education[0].school, "PSG College of Technology");
  assert.match(d.education[0].degree, /^B\.Tech Artificial Intelligence/);
  assert.equal(d.education[0].start, "2023");
  assert.equal(d.education[0].end, "2027");
  assert.match(d.education[0].score, /8\.6/);
  assert.deepEqual(d.experience[0], { title: "Web Intern", org: "Acme Labs", start: "2026", end: "", bullets: ["Built a dashboard used by 40 staff", "Cut page load time by 30%"] });
  assert.deepEqual(d.projects.map((p) => p.name), ["StudyBot", "Expense Tracker"]);
  assert.equal(d.projects[0].link, "https://studybot.example.app");
  assert.deepEqual(d.projects[1].bullets, ["Made a React app with charts"]);
  assert.deepEqual(d.certifications, ["AWS Cloud Practitioner"]);
});

test("skills from the Skills line, plus known skills found anywhere, spelled like the catalogue", () => {
  const d = parseResumeText(SAMPLE, ["JavaScript", "React", "Pandas", "C++"]);
  assert.deepEqual(d.skills, ["Python", "SQL", "React", "Git", "Docker"]);
  assert.ok(parseResumeText("Used pandas daily", ["Pandas"]).skills.includes("Pandas"));
  assert.deepEqual(parseResumeText("Skills: react, sql", ["React", "SQL"]).skills, ["React", "SQL"], "the catalogue spelling wins");
  assert.ok(parseResumeText("Strong in C++ and Go", ["C++"]).skills.includes("C++"));
  assert.equal(parseResumeText("I like reacting fast", ["React"]).skills.includes("React"), false, "whole words only");
});

test("unsafe or junk input is harmless", () => {
  const d = parseResumeText("<script>alert(1)</script>\njavascript:alert(1)\nhttp://evil.example/x");
  assert.equal(d.name, "");
  assert.deepEqual(d.links, ["https://evil.example/x"], "http becomes https; javascript: is never a link");
  assert.deepEqual(parseResumeText(""), EMPTY_DRAFT);
  assert.deepEqual(parseResumeText(undefined as unknown as string), EMPTY_DRAFT);
  const big = parseResumeText("Skills: " + Array.from({ length: 50 }, (_, i) => `skill${i}`).join(", "));
  assert.equal(big.skills.length, 30);
  assert.ok(parseResumeText("x".repeat(MAX_PASTE * 3)).name === "");
});

test("fillEmpty never overwrites what the student typed", () => {
  const found = parseResumeText(SAMPLE);
  const mine = { ...EMPTY_DRAFT, name: "Asha R.", skills: ["Figma"] };
  const { draft, filled } = fillEmpty(mine, found);
  assert.equal(draft.name, "Asha R.");
  assert.deepEqual(draft.skills, ["Figma"]);
  assert.equal(draft.email, "asha.rao@example.com");
  assert.ok(filled.includes("email") && filled.includes("projects") && !filled.includes("name") && !filled.includes("skills"));
  assert.deepEqual(fillEmpty(found, found).filled, []);
});
