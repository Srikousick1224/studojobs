"use client";

import { useState, useTransition } from "react";
import { checklistFor, istTime } from "@/lib/interview-prep/core";
import { saveTicksAction } from "@/lib/interview-prep/actions";
import type { PrepInterview } from "@/lib/interview-prep/queries";
import { Card } from "@/components/ui/Card";

/** Prep checklist for one upcoming interview. Each tick saves straight away (when saving is on). */
export function PrepChecklist({ interview, canSave }: { interview: PrepInterview; canSave: boolean }) {
  const items = checklistFor(interview.mode);
  const [ticks, setTicks] = useState<string[]>(interview.ticks);
  const [msg, setMsg] = useState("");
  const [, start] = useTransition();
  const toggle = (id: string) => {
    const next = ticks.includes(id) ? ticks.filter((t) => t !== id) : [...ticks, id];
    setTicks(next);
    if (canSave) start(async () => { const r = await saveTicksAction({ interviewId: interview.id, ticks: next }); setMsg(r.ok ? "" : r.message); });
  };
  const done = items.filter((i) => ticks.includes(i.id)).length;
  return (
    <Card>
      <h3 className="font-bold text-ink-900">{interview.jobTitle}{interview.companyName && <span className="font-normal text-ink-500"> · {interview.companyName}</span>}</h3>
      <p className="text-sm text-ink-500">{istTime(interview.scheduledAt)} (India time) · {done} of {items.length} ready</p>
      <ul className="mt-3 space-y-2">
        {items.map((i) => (
          <li key={i.id}>
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-500" checked={ticks.includes(i.id)} onChange={() => toggle(i.id)} />
              <span className={ticks.includes(i.id) ? "text-ink-500 line-through" : "text-ink-800"}>{i.label}</span>
            </label>
          </li>
        ))}
      </ul>
      {msg && <p role="status" className="mt-2 text-sm text-rose-700">{msg}</p>}
    </Card>
  );
}
