// LOCAL DEV/TEST ONLY: a tiny stand-in for Anthropic's Messages API, so the AI explanation journey runs without a real
// account or any cost. Start the app with ANTHROPIC_BASE_URL=http://127.0.0.1:54340 and any non-empty ANTHROPIC_API_KEY.
// It records every request body (GET /__last returns the last one) so a journey can check exactly what the app SENT.
import http from "node:http";
import { pathToFileURL } from "node:url";

export const PORT = Number(process.env.FAKE_CLAUDE_PORT ?? 54340);
const requests = [];

export function start() {
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/__last") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ count: requests.length, last: requests.at(-1) ?? null })); }
    if (req.method === "POST" && req.url?.startsWith("/v1/messages")) {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const parsed = JSON.parse(body || "{}");
        requests.push({ headers: { beta: req.headers["anthropic-beta"] ?? null, hasKey: !!(req.headers["x-api-key"] || req.headers.authorization) }, body: parsed });
        const refuse = JSON.stringify(parsed).includes("s4-refuse");
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({
          id: `msg_fake_${requests.length}`, type: "message", role: "assistant", model: parsed.model,
          content: refuse ? [] : [{ type: "text", text: "**Good fit.** Your React and Git skills match two of the four skills it asks for. Learn TypeScript basics before you apply. (fake local answer)" }],
          stop_reason: refuse ? "refusal" : "end_turn", stop_sequence: null,
          usage: { input_tokens: 300, output_tokens: 40 },
        }));
      });
      return;
    }
    res.statusCode = 404; res.end();
  });
  return new Promise((r) => server.listen(PORT, "127.0.0.1", () => r(server)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start().then(() => console.log(`fake Claude on http://127.0.0.1:${PORT}`));
