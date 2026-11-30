# AI match explanations — what it is and how to switch it on

**What it does:** on the student dashboard, inside "Why this match?", a student can press **Explain with AI**. Anthropic's Claude (model `claude-opus-5-5`, low effort, with Anthropic's server-side safety fallback) writes at most 120 words on why the listing fits, which skills to learn, and one next step. It is labelled "Written by AI (Claude). It can be wrong. You decide where to apply."

**The plan's AI rules, and where each is enforced:**
| Rule | How |
|---|---|
| Consent first | Off until the student ticks "I agree" (`ai_consents`, migration 027). "Turn AI off" removes it. The database refuses to log (and the app refuses to show) AI use without consent |
| Nothing personal sent | Only the listing's public text and skills + the student's skill names, city and study year (`buildAiInput`). Never name, e-mail, phone, college, résumé or ids; contact details inside a listing are masked. Proven in the browser journey by recording the exact request |
| Tell the student AI was used | The label under every answer |
| A human decides | The instructions forbid telling the student to apply or not, and forbid promises |
| Log what the AI saw and said | `private.ai_logs` via `log_ai_use()`; if logging fails the answer is NOT shown. The student sees their log in "Download my data"; admins can audit with `admin_ai_uses()` |
| Limits | 10 a day per student in the app, 20 in the database |

**Cost:** about 300-500 input and 100-200 output tokens per explanation, at $4 / $20 per million tokens: roughly $0.005 (under ₹1) each. Set a monthly spend limit in the Anthropic console.

**Package:** `@anthropic-ai/sdk` 1.8.0 (Anthropic's official library, Apache-2.0), pinned exactly; `npm audit` 0 vulnerabilities on 2026-11-30.

## Switching it on (Harish, one step at a time; staging first)
1. Apply migration 027 on staging (after 009-026). Needs your approval.
2. Create an account at console.anthropic.com (separate from your Claude plan; paid by usage). Set a low **monthly spend limit** first (for example $5).
3. Create an API key there. Do not paste it into any chat.
4. In Vercel (staging), add a **server-only** environment variable `ANTHROPIC_API_KEY` (never `NEXT_PUBLIC_`). Redeploy.
5. Sign in as a test student, open "Why this match?", agree, press Explain with AI, then check "Download my data" shows the use.

To switch it off at any time: delete `ANTHROPIC_API_KEY` in Vercel and redeploy. The button disappears.

## Testing without an account
`scripts/dev/fake-claude.mjs` is a local stand-in for Anthropic's API (no account, no cost). Run the app with `ANTHROPIC_BASE_URL=http://127.0.0.1:54340` and any non-empty `ANTHROPIC_API_KEY`; the `stage4.mjs` journey then tests the whole AI flow, including what was sent.
