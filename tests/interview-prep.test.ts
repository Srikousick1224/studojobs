import { test } from "node:test";
import assert from "node:assert/strict";
import { answerFeedback, checklistFor, cleanTicks, isBankQuestion, istTime, QUESTION_BANK, tidyAnswer, trackFor } from "../src/lib/interview-prep/core";

const words = (n: number, w = "word") => Array(n).fill(w).join(" ");

test("the bank has unique ids that fit the database key rule, and every track has questions", () => {
  const ids = QUESTION_BANK.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9-]{1,40}$/, id);
  for (const t of ["general", "software", "data", "design", "business"]) assert.ok(QUESTION_BANK.some((q) => q.track === t), t);
  assert.equal(isBankQuestion("sw-1"), true);
  assert.equal(isBankQuestion("../x"), false);
  assert.equal(isBankQuestion(5), false);
});

test("trackFor: title first, then category", () => {
  assert.equal(trackFor("Frontend Developer Intern"), "software");
  assert.equal(trackFor("Data Analyst"), "data");
  assert.equal(trackFor("UI/UX Design Intern"), "design");
  assert.equal(trackFor("Marketing Associate"), "business");
  assert.equal(trackFor("Intern", "Engineering - software"), "software");
  assert.equal(trackFor("Email marketing intern"), "business", "'ai' inside 'email' is not AI");
  assert.equal(trackFor("Content writer"), "general");
});

test("tidyAnswer: trims lines, drops spaces before new lines, max 2 blank lines, max 3000", () => {
  assert.equal(tidyAnswer("  Hello   world  \r\n\r\n\r\n\r\nBye  "), "Hello world\n\nBye");
  assert.equal(tidyAnswer("a   \nb"), "a\nb");
  assert.equal(tidyAnswer(42), "");
  assert.equal(tidyAnswer("x".repeat(5000)).length, 3000);
});

test("length and speaking time at 130 words per minute", () => {
  assert.deepEqual(answerFeedback("Introduction", ""), { words: 0, seconds: 0, good: [], improve: ["Write your answer, then read it out loud once."] });
  const short = answerFeedback("Introduction", words(39));
  assert.ok(short.improve.some((x) => /Too short/.test(x)));
  const ok = answerFeedback("Introduction", words(130));
  assert.equal(ok.seconds, 60);
  assert.ok(ok.good.some((x) => /Good length/.test(x)));
  assert.ok(answerFeedback("Introduction", words(251)).improve.some((x) => /Too long/.test(x)));
  assert.ok(answerFeedback("Introduction", words(250)).good.some((x) => /Good length/.test(x)));
  assert.ok(answerFeedback("Introduction", words(40)).good.some((x) => /Good length/.test(x)));
});

test("stories (STAR): situation, result, and 'I' not only 'we'", () => {
  const good = answerFeedback("Behavioural", `During my second year I led a team of 4. ${words(40)} As a result we cut load time by 30%.`);
  assert.ok(good.good.some((x) => /situation/.test(x)));
  assert.ok(good.good.some((x) => /result/.test(x)));
  const bad = answerFeedback("Teamwork", `We did it. We planned. We built. Our team was good. ${words(40)}`);
  assert.ok(bad.improve.some((x) => /situation/.test(x)));
  assert.ok(bad.improve.some((x) => /result/.test(x)));
  assert.ok(bad.improve.some((x) => /YOU did/.test(x)));
  assert.equal(answerFeedback("Behavioural", `During the project I and we ${words(50)} result`).improve.some((x) => /YOU/.test(x)), false, "as many I as we is fine");
  assert.equal(answerFeedback("Introduction", `We we we ${words(50)}`).improve.some((x) => /YOU/.test(x)), false, "only for stories");
});

test("explanations need an example; fillers, clichés and blaming are flagged", () => {
  assert.ok(answerFeedback("Technical thinking", words(60)).improve.some((x) => /example/.test(x)));
  assert.ok(answerFeedback("Technical thinking", `For example ${words(60)}`).good.some((x) => /example/.test(x)));
  assert.ok(answerFeedback("Introduction", `basically um actually ${words(60)}`).improve.some((x) => /3 found/.test(x)));
  assert.equal(answerFeedback("Introduction", `basically actually ${words(60)}`).improve.some((x) => /filler/.test(x)), false, "2 is fine");
  assert.ok(answerFeedback("Introduction", `I am a hard worker and ${words(60)}`).improve.some((x) => /hard worker/.test(x)));
  assert.ok(answerFeedback("Teamwork", `It was their fault ${words(60)}`).improve.some((x) => /blaming/.test(x)));
});

test("checklists per interview mode, and only known ticks are kept", () => {
  assert.ok(checklistFor("video").some((c) => c.id === "av"));
  assert.ok(checklistFor("onsite").some((c) => c.id === "route"));
  assert.equal(checklistFor("phone").some((c) => c.id === "av"), false);
  for (const m of ["video", "phone", "onsite"] as const) assert.ok(checklistFor(m).some((c) => c.id === "questions"), m);
  assert.deepEqual(cleanTicks("phone", ["signal", "av", "signal", 3, "<x>"]), ["signal"]);
  assert.deepEqual(cleanTicks("video", "nope"), []);
});

test("istTime shows India time whatever the server time zone", () => {
  process.env.TZ = "America/New_York"; // a server far from India
  assert.match(istTime("2026-12-01T10:00:00Z"), /3:30\s?pm/i);
  assert.match(istTime("2026-12-01T10:00:00Z"), /1 Dec/);
  assert.equal(istTime("not a date"), "");
});
