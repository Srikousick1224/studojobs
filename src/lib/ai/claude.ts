import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { AI_MODEL, cleanOutput, SYSTEM_PROMPT, userPrompt, type AiInput, type AiResult } from "./core";

/** True only when the server has its own Anthropic key (server-only variable, never NEXT_PUBLIC_). */
export const aiConfigured = () => !!process.env.ANTHROPIC_API_KEY?.trim();

type Create = (params: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage>;

let client: Anthropic | null = null;
function defaultCreate(): Create {
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 30_000, maxRetries: 1 });
  return (params) => client!.beta.messages.create(params);
}

/**
 * One short explanation from Claude. Low effort (a simple task); the server-side safety fallback is switched on, so if the
 * model declines for a safety reason the API retries on a fallback model inside the same call. `create` can be replaced in tests.
 */
export async function explainWithClaude(input: AiInput, create: Create = defaultCreate()): Promise<AiResult> {
  try {
    const res = await create({
      model: AI_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt(input) }],
    });
    if (res.stop_reason === "refusal") return { outcome: "refused", text: "" };
    const text = cleanOutput(res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(" "));
    return text ? { outcome: "ok", text } : { outcome: "error", text: "" };
  } catch (e) {
    // Typed SDK errors (rate limit, authentication, server). The student never sees the raw message.
    if (e instanceof Anthropic.RateLimitError) console.error("[ai] rate limited by the AI service");
    else if (e instanceof Anthropic.AuthenticationError) console.error("[ai] the Anthropic key was refused: check ANTHROPIC_API_KEY");
    else if (e instanceof Anthropic.APIError) console.error(`[ai] AI service error ${e.status ?? ""}`);
    else console.error("[ai] AI call failed");
    return { outcome: "error", text: "" };
  }
}
