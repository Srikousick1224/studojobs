"use client";

import { useMemo, useState, useTransition } from "react";
import { CheckCircle2, Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Misc";
import { answerFeedback, MAX_ANSWER, QUESTION_BANK, TRACK_LABEL, type Track } from "@/lib/interview-prep/core";
import { saveAnswerAction } from "@/lib/interview-prep/actions";
import type { ActionResult } from "@/lib/stage-e/result";

export function AnswerPractice({ answers, canSave, startTrack = "general" }: { answers: Record<string, string>; canSave: boolean; startTrack?: Track }) {
  const [track, setTrack] = useState<Track>(startTrack);
  const list = QUESTION_BANK.filter((q) => q.track === track);
  const [qid, setQid] = useState(list[0]?.id ?? QUESTION_BANK[0].id);
  const q = QUESTION_BANK.find((x) => x.id === qid) ?? QUESTION_BANK[0];
  const [drafts, setDrafts] = useState<Record<string, string>>(answers);
  const text = drafts[q.id] ?? "";
  const fb = useMemo(() => answerFeedback(q.kind, text), [q.kind, text]);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();

  return (
    <Card>
      <h2 className="text-lg font-bold">Practise an answer</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold text-ink-700">Role
          <select className="mt-1 h-10 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-ink-200" value={track} onChange={(e) => { const t = e.target.value as Track; setTrack(t); setQid(QUESTION_BANK.find((x) => x.track === t)!.id); setResult(null); }}>
            {(Object.keys(TRACK_LABEL) as Track[]).map((t) => <option key={t} value={t}>{TRACK_LABEL[t]}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-ink-700">Question
          <select className="mt-1 h-10 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-ink-200" value={qid} onChange={(e) => { setQid(e.target.value); setResult(null); }}>
            {list.map((x) => <option key={x.id} value={x.id}>{x.question}{drafts[x.id] ? " ✓" : ""}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-4 font-semibold text-ink-900">{q.question}</p>
      <p className="text-sm text-ink-500">Tip: {q.tip}</p>
      <label className="mt-3 block text-xs font-semibold text-ink-700">Your answer
        <textarea className="mt-1 min-h-40 w-full rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-ink-200 focus:outline-none focus:ring-2 focus:ring-brand-400" maxLength={MAX_ANSWER} value={text} onChange={(e) => setDrafts((d) => ({ ...d, [q.id]: e.target.value }))} />
      </label>
      <div className="mt-3 rounded-xl bg-ink-50 p-3 text-sm" aria-live="polite">
        <p className="font-semibold text-ink-800">{fb.words} words · about {fb.seconds} seconds to say · feedback by simple rules, not AI</p>
        {fb.good.map((g) => <p key={g} className="mt-1 flex gap-2 text-mint-700"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{g}</p>)}
        {fb.improve.map((g) => <p key={g} className="mt-1 flex gap-2 text-ink-700"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />{g}</p>)}
      </div>
      {canSave ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" disabled={pending} aria-busy={pending} onClick={() => start(async () => setResult(await saveAnswerAction({ questionId: q.id, text })))}>{pending ? "Saving…" : "Save answer"}</Button>
          {result && <span role="status" className={result.ok ? "text-sm text-mint-700" : "text-sm text-rose-700"}>{result.message}</span>}
        </div>
      ) : <div className="mt-3"><Notice tone="warn">Saving answers is not switched on yet. Practice still works.</Notice></div>}
    </Card>
  );
}
