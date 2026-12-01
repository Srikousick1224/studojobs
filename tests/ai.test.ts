import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { AI_LABEL, AI_MODEL, buildAiInput, cleanOutput, SYSTEM_PROMPT, userPrompt } from "../src/lib/ai/core";
import { explainWithClaude } from "../src/lib/ai/claude";

const ROOT = path.resolve(__dirname, "..");
const JOB = { title: "Frontend Intern", summary: "Build React pages. Contact hr@acme.in or +91 98765 43210.", skills: ["React", "Git", "React"], location: "Bengaluru", workMode: "hybrid", type: "internship", level: "internship" };
const STUDENT = { skills: ["React", "SQL"], city: "Bengaluru", stage: "final" as const };

test("only the minimum is sent: no name, e-mail, phone, college, résumé or ids", () => {
  const input = buildAiInput(JOB, STUDENT);
  assert.deepEqual(Object.keys(input.student).sort(), ["city", "skills", "stage"]);
  assert.deepEqual(Object.keys(input.job).sort(), ["level", "location", "skills", "summary", "title", "type", "workMode"]);
  const s = JSON.stringify(input);
  assert.ok(!s.includes("hr@acme.in") && !s.includes("98765"), "contact details inside a listing are masked");
  assert.deepEqual(input.job.skills, ["React", "Git"], "no duplicates");
  assert.equal(buildAiInput({ ...JOB, summary: "word ".repeat(2000) }, STUDENT).job.summary.length, 600);
  assert.equal(buildAiInput(JOB, { ...STUDENT, skills: Array.from({ length: 50 }, (_, i) => `S${i}`) }).student.skills.length, 30);
  assert.ok(new TextEncoder().encode(JSON.stringify(buildAiInput({ ...JOB, summary: "long words ".repeat(2000), title: "title ".repeat(200) }, STUDENT))).length < 4096, "fits the database's 4 KB log limit");
});

test("the instructions follow the plan's AI rules", () => {
  for (const rule of [/at most 120 words/, /Use only those facts/, /Never promise/, /the student decides/, /no markdown/]) assert.match(SYSTEM_PROMPT, rule);
  assert.ok(userPrompt(buildAiInput(JOB, STUDENT)).includes('"skills":["React","SQL"]'));
  assert.match(AI_LABEL, /Written by AI.*can be wrong.*You decide/);
});

test("cleanOutput: plain text, no markdown or HTML, at most 900 characters ending at a sentence", () => {
  assert.equal(cleanOutput("## Fit\n**React** matches.\n- Learn `Git`.\n<script>x</script>"), "Fit React matches. Learn Git. x");
  const long = cleanOutput(("This is a sentence that is long enough. ").repeat(40));
  assert.ok(long.length <= 900 && long.endsWith("."));
  assert.ok(cleanOutput("a".repeat(2000)).endsWith("…"));
  assert.equal(cleanOutput(""), "");
});

type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;
const reply = (over: Partial<Anthropic.Beta.BetaMessage>): Anthropic.Beta.BetaMessage =>
  ({ id: "m", type: "message", role: "assistant", model: AI_MODEL, content: [{ type: "text", text: "Your **React** fits." }], stop_reason: "end_turn", ...over }) as unknown as Anthropic.Beta.BetaMessage;

test("the request: Claude Opus 5.5, low effort, server-side safety fallback, the system rules, only the minimal input", async () => {
  let seen: Params | null = null;
  const r = await explainWithClaude(buildAiInput(JOB, STUDENT), async (p) => { seen = p; return reply({}); });
  assert.deepEqual(r, { outcome: "ok", text: "Your React fits." });
  const p = seen as unknown as Params;
  assert.equal(p.model, "claude-opus-5-5");
  assert.deepEqual(p.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(p.fallbacks, "default");
  assert.deepEqual(p.output_config, { effort: "low" });
  assert.equal(p.system, SYSTEM_PROMPT);
  assert.equal(p.messages.length, 1);
  assert.ok(!JSON.stringify(p).includes("hr@acme.in"));
  assert.equal("thinking" in p, false, "thinking cannot be turned off on this model, so it is not sent");
});

test("a refusal, an empty answer and an API error never reach the student as text", async () => {
  assert.deepEqual(await explainWithClaude(buildAiInput(JOB, STUDENT), async () => reply({ stop_reason: "refusal" })), { outcome: "refused", text: "" });
  assert.deepEqual(await explainWithClaude(buildAiInput(JOB, STUDENT), async () => reply({ content: [] })), { outcome: "error", text: "" });
  const quiet = console.error; console.error = () => {};
  try {
    const rate = new Anthropic.RateLimitError(429, { error: { message: "slow down" } }, "slow down", new Headers());
    assert.deepEqual(await explainWithClaude(buildAiInput(JOB, STUDENT), async () => { throw rate; }), { outcome: "error", text: "" });
    assert.deepEqual(await explainWithClaude(buildAiInput(JOB, STUDENT), async () => { throw new Error("network"); }), { outcome: "error", text: "" });
  } finally { console.error = quiet; }
});

test("the server action keeps the plan's order: consent → limit → AI → log → show", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "lib", "ai", "actions.ts"), "utf8");
  const at = (s: string) => { const i = src.indexOf(s); assert.ok(i > 0, s); return i; };
  const body = src.slice(at("export async function explainMatchAction"));
  const pos = (s: string) => { const i = body.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(pos("aiConfigured()") < pos('from("ai_consents")'));
  assert.ok(pos('from("ai_consents")') < pos('sharedRateLimit("ai-explain"'));
  assert.ok(pos('sharedRateLimit("ai-explain"') < pos("explainWithClaude(input)"));
  assert.ok(pos("explainWithClaude(input)") < pos('rpc("log_ai_use"'));
  assert.ok(pos('rpc("log_ai_use"') < pos("return { ok: true, text"));
  assert.match(body, /if \(logError\) return \{ ok: false/);
});

test("the key is server-only and never public", () => {
  const claude = fs.readFileSync(path.join(ROOT, "src", "lib", "ai", "claude.ts"), "utf8");
  assert.match(claude, /^import "server-only";/);
  assert.match(claude, /process\.env\.ANTHROPIC_API_KEY/);
  for (const f of ["src/components/features/AiExplain.tsx", "src/components/features/MatchReasons.tsx"]) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), "utf8"), /ANTHROPIC|@anthropic-ai\/sdk/, f);
  assert.match(fs.readFileSync(path.join(ROOT, ".env.example"), "utf8"), /^ANTHROPIC_API_KEY=$/m);
});
