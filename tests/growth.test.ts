import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { collegeMessage, highlights, readSummary } from "../src/lib/college/core";

const ROOT = path.resolve(__dirname, "..");

test("readSummary reads the function's row and never shows negative or broken numbers", () => {
  assert.deepEqual(readSummary([{ students: 5, applied_students: 3, applications: 9, interviews: 2, selected: 1, active_30_days: 2 }]), { students: 5, appliedStudents: 3, applications: 9, interviews: 2, selected: 1, active30: 2 });
  assert.deepEqual(readSummary(null), { students: 0, appliedStudents: 0, applications: 0, interviews: 0, selected: 0, active30: 0 });
  assert.equal(readSummary([{ students: -3 }]).students, 0);
  assert.equal(readSummary([{ students: "abc" }]).students, 0);
});

test("highlights: plain sentences, singular/plural, a nudge when students have not applied", () => {
  assert.match(highlights(readSummary(null))[0], /No student has chosen/);
  const h = highlights({ students: 4, appliedStudents: 3, applications: 1, interviews: 1, selected: 0, active30: 1 });
  assert.equal(h[0], "4 students share progress with you.");
  assert.equal(h[1], "75% of them have applied at least once; 1 applied in the last 30 days.");
  assert.equal(h[2], "1 interview and 0 offers from 1 application.");
  assert.equal(h[3], "1 student has not applied yet: a résumé workshop may help.");
  assert.equal(highlights({ students: 1, appliedStudents: 1, applications: 0, interviews: 0, selected: 0, active30: 0 }).length, 2);
});

test("messages come only from fixed codes", () => {
  assert.match(collegeMessage("shared")!, /placement office/);
  assert.equal(collegeMessage("<b>hi</b>"), null);
  assert.equal(collegeMessage("constructor"), null);
});

test("the placement page, the export and the Find jobs strip are wired the safe way", () => {
  const page = fs.readFileSync(path.join(ROOT, "src", "app", "(site)", "college", "page.tsx"), "utf8");
  assert.match(page, /redirect\("\/login\?next=\/college"\)/);
  assert.match(page, /index: false/);
  const exp = fs.readFileSync(path.join(ROOT, "src", "app", "api", "account", "export", "route.ts"), "utf8");
  for (const t of ["saved_searches", "resume_drafts", "interview_prep", "college_consents"]) assert.ok(exp.includes(`mine("${t}"`), t);
  const jobs = fs.readFileSync(path.join(ROOT, "src", "app", "(site)", "jobs", "page.tsx"), "utf8");
  assert.match(jobs, /paid promotion by the employer/, "featured listings are labelled as paid");
  assert.match(jobs, /noFilters \? listFeaturedJobs\(\)/, "featured strip only on the plain first page");
  const fq = fs.readFileSync(path.join(ROOT, "src", "lib", "featured", "queries.ts"), "utf8");
  assert.match(fq, /select\("job_id, featured_until"\)/, "the public strip never asks for the private note");
});
