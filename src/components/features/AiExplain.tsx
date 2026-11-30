"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { explainMatchAction, giveAiConsentAction, withdrawAiConsentAction } from "@/lib/ai/actions";

/** "Explain with AI" inside "Why this match?". Off until the student agrees; clearly labelled; they can turn it off. */
export function AiExplain({ jobId, consent: initialConsent }: { jobId: string; consent: boolean }) {
  const [consent, setConsent] = useState(initialConsent);
  const [agree, setAgree] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();

  const explain = () => start(async () => {
    setMsg("");
    const r = await explainMatchAction({ jobId });
    if (r.ok) { setText(r.text); setLabel(r.label); } else { setMsg(r.message); if (r.needConsent) setConsent(false); }
  });

  return (
    <div className="mt-3 rounded-xl bg-white/70 p-3 ring-1 ring-brand-100">
      {!consent ? (
        <div className="space-y-2">
          <p className="text-xs text-ink-600">
            Optional: ask AI (Anthropic&apos;s Claude) to explain this match in plain words. We send only this listing&apos;s public text and skills, plus your skill names, city and study year. Never your name, contact details or résumé. Each use is logged so you can check it.
          </p>
          <label className="flex items-start gap-2 text-xs font-semibold text-ink-800">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-500" />
            I agree to use AI explanations
          </label>
          <Button type="button" size="sm" variant="secondary" disabled={!agree || pending} onClick={() => start(async () => { const r = await giveAiConsentAction(); setMsg(r.message); if (r.ok) setConsent(true); })}>Turn on AI explanations</Button>
        </div>
      ) : text ? (
        <div>
          <p className="flex items-center gap-1.5 text-xs font-bold text-brand-700"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> AI explanation</p>
          <p className="mt-1 whitespace-pre-line text-sm text-ink-800">{text}</p>
          <p className="mt-2 text-xs text-ink-500">{label}</p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={explain} disabled={pending} aria-busy={pending}><Sparkles className="h-4 w-4" aria-hidden="true" /> {pending ? "Asking AI…" : "Explain with AI"}</Button>
          <button type="button" className="text-xs font-semibold text-ink-500 underline-offset-2 hover:underline" onClick={() => start(async () => { const r = await withdrawAiConsentAction(); setMsg(r.message); if (r.ok) setConsent(false); })}>Turn AI off</button>
        </div>
      )}
      {msg && <p role="status" className="mt-2 text-xs text-ink-600">{msg}</p>}
    </div>
  );
}
