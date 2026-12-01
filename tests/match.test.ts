import { test } from "node:test";
import assert from "node:assert/strict";
import { citiesIn, FIRST_CITY, rankMatches, scoreMatch, studyStage, type MatchJob, type MatchStudent } from "../src/lib/match/match-core";

const NOW = 2026;
const sm = (s: MatchStudent, j: MatchJob) => scoreMatch(s, j, NOW);
const student = (o: Partial<MatchStudent> = {}): MatchStudent => ({ skills: ["React", "SQL"], location: null, preferredLocations: [], graduationYear: null, prefs: null, ...o });
const job = (o: Partial<MatchJob> = {}): MatchJob => ({ id: "a", skills: ["React", "SQL"], location: "Chennai", type: "internship", employment: "full_time", workMode: "onsite", level: "internship", publishedAt: "2026-11-01T00:00:00Z", ...o });

test("decision F: the first city is Bengaluru and all its spellings are understood", () => {
  assert.equal(FIRST_CITY, "Bengaluru");
  for (const t of ["Bengaluru", "bangalore", "BENGALOORU", "BLR", "Whitefield, Bengaluru", "Bangalore (Karnataka)"]) assert.deepEqual(citiesIn(t), ["Bengaluru"], t);
});

test("cities are whole place names: Navi Mumbai is not Mumbai, New Delhi is Delhi, empty text is no city", () => {
  assert.deepEqual(citiesIn("Navi Mumbai"), []);
  assert.deepEqual(citiesIn("New Delhi"), ["Delhi"]);
  assert.deepEqual(citiesIn("Madras / Bombay"), ["Chennai", "Mumbai"]);
  assert.deepEqual(citiesIn(""), []);
  assert.deepEqual(citiesIn(null), []);
  assert.deepEqual(citiesIn("Bengaluruxyz"), []);
});

test("only skills known: the score is the share of the listing's skills the student has", () => {
  assert.equal(sm(student(), job())!.score, 100);
  assert.equal(sm(student({ skills: ["react"] }), job())!.score, 50, "skills match without case");
  assert.equal(sm(student({ skills: ["React"] }), job({ skills: ["React", "SQL", "Git", "Docker"] }))!.score, 25);
});

test("no shared skill, or a listing without skills: not a match at all", () => {
  assert.equal(sm(student({ skills: ["Excel"] }), job()), null);
  assert.equal(sm(student(), job({ skills: [] })), null);
});

test("matched and missing skills are listed, duplicates once", () => {
  const r = sm(student({ skills: ["React"] }), job({ skills: ["React", "react", "Git"] }))!;
  assert.deepEqual(r.matched, ["react"]);
  assert.deepEqual(r.missing, ["Git"]);
  assert.match(r.reasons[0], /1 of 2 skills/);
});

test("city: counts when the student's city or a preferred city is the listing's city; skipped when the student has none", () => {
  const blr = job({ location: "Bangalore" });
  assert.equal(sm(student({ location: "Bengaluru" }), blr)!.score, 100);
  assert.equal(sm(student({ preferredLocations: ["Chennai", "BLR"] }), blr)!.score, 100);
  const other = sm(student({ location: "Pune" }), blr)!;
  assert.equal(other.score, Math.round((100 * 50) / 70));
  assert.equal(sm(student(), blr)!.score, 100, "no city saved: city is skipped, not counted as a miss");
});

test("remote listings always count for the city, even with no city saved", () => {
  const r = sm(student({ location: "Pune" }), job({ workMode: "remote", location: "Anywhere" }))!;
  assert.equal(r.score, 100);
  assert.ok(r.reasons.some((x) => /Remote/.test(x)));
});

test("study stage from the graduation year", () => {
  assert.equal(studyStage(2025, NOW), "graduated");
  assert.equal(studyStage(2026, NOW), "final");
  assert.equal(studyStage(2027, NOW), "final");
  assert.equal(studyStage(2028, NOW), "studying");
  assert.equal(studyStage(null, NOW), null);
  // still studying: an internship fits, a junior job does not
  assert.equal(sm(student({ graduationYear: 2029 }), job({ level: "internship" }))!.score, 100);
  assert.equal(sm(student({ graduationYear: 2029 }), job({ level: "junior" }))!.score, Math.round((100 * 50) / 60));
  assert.equal(sm(student({ graduationYear: 2024 }), job({ level: "junior" }))!.score, 100);
  assert.equal(sm(student({ graduationYear: 2024 }), job({ level: "internship" }))!.score, Math.round((100 * 50) / 60));
});

test("type of work and work style come from Settings and are skipped when nothing is saved", () => {
  const prefs = { jobTypes: ["full_time" as const], workModes: ["hybrid" as const] };
  const ft = job({ type: "job", employment: "full_time", workMode: "hybrid" });
  assert.equal(sm(student({ prefs }), ft)!.score, 100);
  assert.equal(sm(student({ prefs }), job({ type: "internship", workMode: "onsite" }))!.score, Math.round((100 * 50) / 70));
  assert.equal(sm(student({ prefs: { jobTypes: [], workModes: [] } }), job())!.score, 100, "empty choices are skipped");
  assert.equal(sm(student({ prefs: { jobTypes: ["part_time"], workModes: [] } }), job({ employment: "part_time" }))!.score, 100);
  assert.equal(sm(student({ prefs: { jobTypes: ["freelance"], workModes: [] } }), job({ type: "freelance" }))!.score, 100);
  assert.equal(sm(student({ prefs: { jobTypes: ["full_time"], workModes: [] } }), job({ type: "internship", employment: "full_time" }))!.score, Math.round((100 * 50) / 65), "a full-time internship is not a full-time job");
});

test("all five parts together use the plan's weights 50/20/15/10/5", () => {
  const s = student({ skills: ["React"], location: "Bengaluru", graduationYear: 2027, prefs: { jobTypes: ["internship"], workModes: ["onsite"] } });
  const r = scoreMatch(s, job({ location: "Bengaluru", skills: ["React", "SQL"] }), NOW)!;
  assert.equal(r.score, 25 + 20 + 15 + 10 + 5);
  assert.equal(r.reasons.length, 5);
});

test("ranking: best first, ties to the newer listing, then the id; limit respected; non-matches dropped", () => {
  const s = student({ skills: ["React"] });
  const jobs = [
    job({ id: "c", skills: ["React", "Git"], publishedAt: "2026-11-20T00:00:00Z" }),
    job({ id: "b", skills: ["React"], publishedAt: "2026-11-01T00:00:00Z" }),
    job({ id: "a", skills: ["React"], publishedAt: "2026-11-01T00:00:00Z" }),
    job({ id: "d", skills: ["React"], publishedAt: "2026-11-10T00:00:00Z" }),
    job({ id: "e", skills: ["Excel"] }),
  ];
  assert.deepEqual(rankMatches(s, jobs, NOW, 10).map((m) => m.jobId), ["d", "a", "b", "c"]);
  assert.deepEqual(rankMatches(s, jobs, NOW, 2).map((m) => m.jobId), ["d", "a"]);
  assert.deepEqual(rankMatches(s, jobs, NOW, -1), []);
});
