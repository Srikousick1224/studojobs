"use client";

import { useMemo, useState, useTransition } from "react";
import { AlertTriangle, ClipboardPaste, Lightbulb, Plus, Printer, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Misc";
import { checkResume, pdfFileName, resumeDraft, type ResumeDraft } from "@/lib/resume-builder/core";
import { deleteResumeDraftAction, saveResumeDraftAction } from "@/lib/resume-builder/actions";
import { fillEmpty, MAX_PASTE, parseResumeText } from "@/lib/resume-builder/parse";
import type { ActionResult } from "@/lib/stage-e/result";
import { ResumePreview } from "./ResumePreview";

const box = "w-full rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-ink-200 focus:outline-none focus:ring-2 focus:ring-brand-400";
const lines = (v: string[]) => v.join("\n");
const split = (v: string) => v.split("\n");

function Field({ label, value, onChange, max, area }: { label: string; value: string; onChange: (v: string) => void; max: number; area?: boolean }) {
  return (
    <label className="block text-xs font-semibold text-ink-700">
      {label}
      {area
        ? <textarea className={`${box} mt-1 min-h-20`} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
        : <input className={`${box} mt-1 h-10`} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

export function ResumeBuilder({ initial, canSave, knownSkills = [] }: { initial: ResumeDraft; canSave: boolean; knownSkills?: string[] }) {
  const [d, setD] = useState<ResumeDraft>(initial);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const [paste, setPaste] = useState("");
  const [pasteMsg, setPasteMsg] = useState("");
  const fillFromPaste = () => {
    const { draft, filled } = fillEmpty(d, parseResumeText(paste, knownSkills));
    setD(draft);
    setPaste("");
    setPasteMsg(filled.length ? `Filled ${filled.length} empty ${filled.length === 1 ? "part" : "parts"}. Check everything before you print.` : "Nothing new found. Your own text was kept as it is.");
  };
  const check = useMemo(() => checkResume(d), [d]);
  const set = <K extends keyof ResumeDraft>(k: K, v: ResumeDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setAt = <K extends "education" | "experience" | "projects">(k: K, i: number, patch: Partial<ResumeDraft[K][number]>) =>
    setD((x) => ({ ...x, [k]: x[k].map((e, j) => (j === i ? { ...e, ...patch } : e)) }));
  const remove = (k: "education" | "experience" | "projects", i: number) => setD((x) => ({ ...x, [k]: x[k].filter((_, j) => j !== i) }));

  const save = () => start(async () => {
    const parsed = resumeDraft.safeParse(d);
    setResult(parsed.success ? await saveResumeDraftAction(parsed.data) : { ok: false, message: parsed.error.issues[0]?.message ?? "Some fields are not valid." });
  });
  const reset = () => { if (confirm("Delete the saved draft and start again from your profile?")) start(async () => setResult(await deleteResumeDraftAction())); };
  const print = () => { const old = document.title; document.title = pdfFileName(d.name); window.print(); document.title = old; };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-4 print:hidden">
        <details className="rounded-2xl bg-white p-5 shadow-soft ring-1 ring-ink-100">
          <summary className="flex cursor-pointer items-center gap-2 text-base font-bold text-ink-900"><ClipboardPaste className="h-5 w-5 text-brand-600" aria-hidden="true" /> Fill from my old résumé (optional)</summary>
          <p className="mt-2 text-sm text-ink-600">Open your old résumé, select all the text, copy it and paste it here. Simple rules (not AI) fill only the empty parts. It runs in your browser: the text is not uploaded or saved.</p>
          <textarea aria-label="Paste your old résumé text" className={`${box} mt-3 min-h-32`} maxLength={MAX_PASTE} value={paste} onChange={(e) => setPaste(e.target.value)} />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" size="sm" disabled={!paste.trim()} onClick={fillFromPaste}>Fill empty parts</Button>
            {pasteMsg && <span role="status" className="text-sm text-ink-600">{pasteMsg}</span>}
          </div>
        </details>
        <Card>
          <h2 className="mb-3 text-lg font-bold">About you</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name" value={d.name} max={80} onChange={(v) => set("name", v)} />
            <Field label="Headline" value={d.headline} max={120} onChange={(v) => set("headline", v)} />
            <Field label="E-mail" value={d.email} max={254} onChange={(v) => set("email", v)} />
            <Field label="Phone" value={d.phone} max={20} onChange={(v) => set("phone", v)} />
            <Field label="City" value={d.location} max={100} onChange={(v) => set("location", v)} />
            <Field label="Links (one per line, https://)" value={lines(d.links)} max={850} area onChange={(v) => set("links", split(v).slice(0, 4))} />
          </div>
          <div className="mt-3"><Field label="Summary (2-3 lines)" value={d.summary} max={600} area onChange={(v) => set("summary", v)} /></div>
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-bold">Education</h2>
          {d.education.map((e, i) => (
            <fieldset key={i} className="mb-3 grid gap-2 rounded-xl p-3 ring-1 ring-ink-100 sm:grid-cols-2">
              <legend className="sr-only">Education {i + 1}</legend>
              <Field label="College or school" value={e.school} max={150} onChange={(v) => setAt("education", i, { school: v })} />
              <Field label="Degree" value={e.degree} max={150} onChange={(v) => setAt("education", i, { degree: v })} />
              <Field label="From" value={e.start} max={20} onChange={(v) => setAt("education", i, { start: v })} />
              <Field label="To" value={e.end} max={20} onChange={(v) => setAt("education", i, { end: v })} />
              <Field label="Marks / CGPA" value={e.score} max={40} onChange={(v) => setAt("education", i, { score: v })} />
              <Button type="button" variant="ghost" size="sm" onClick={() => remove("education", i)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Remove</Button>
            </fieldset>
          ))}
          {d.education.length < 4 && <Button type="button" variant="secondary" size="sm" onClick={() => set("education", [...d.education, { school: "", degree: "", start: "", end: "", score: "" }])}><Plus className="h-4 w-4" aria-hidden="true" /> Add education</Button>}
        </Card>

        {(["experience", "projects"] as const).map((k) => (
          <Card key={k}>
            <h2 className="mb-3 text-lg font-bold">{k === "experience" ? "Internships and experience" : "Projects"}</h2>
            {d[k].map((e, i) => (
              <fieldset key={i} className="mb-3 grid gap-2 rounded-xl p-3 ring-1 ring-ink-100 sm:grid-cols-2">
                <legend className="sr-only">{k} {i + 1}</legend>
                {"title" in e ? (
                  <>
                    <Field label="Role" value={e.title} max={100} onChange={(v) => setAt("experience", i, { title: v })} />
                    <Field label="Company" value={e.org} max={120} onChange={(v) => setAt("experience", i, { org: v })} />
                    <Field label="From" value={e.start} max={20} onChange={(v) => setAt("experience", i, { start: v })} />
                    <Field label="To" value={e.end} max={20} onChange={(v) => setAt("experience", i, { end: v })} />
                  </>
                ) : (
                  <>
                    <Field label="Project name" value={e.name} max={100} onChange={(v) => setAt("projects", i, { name: v })} />
                    <Field label="Link (https://)" value={e.link} max={200} onChange={(v) => setAt("projects", i, { link: v })} />
                  </>
                )}
                <div className="sm:col-span-2"><Field label="What you did (one point per line)" value={lines(e.bullets)} max={1500} area onChange={(v) => setAt(k, i, { bullets: split(v).slice(0, 6) })} /></div>
                <Button type="button" variant="ghost" size="sm" onClick={() => remove(k, i)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Remove</Button>
              </fieldset>
            ))}
            {d[k].length < 6 && (
              <Button type="button" variant="secondary" size="sm" onClick={() => (k === "experience" ? set("experience", [...d.experience, { title: "", org: "", start: "", end: "", bullets: [] }]) : set("projects", [...d.projects, { name: "", link: "", bullets: [] }]))}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Add {k === "experience" ? "experience" : "project"}
              </Button>
            )}
          </Card>
        ))}

        <Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Skills (one per line)" value={lines(d.skills)} max={1300} area onChange={(v) => set("skills", split(v).slice(0, 30))} />
            <Field label="Certifications (one per line)" value={lines(d.certifications)} max={1300} area onChange={(v) => set("certifications", split(v).slice(0, 10))} />
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        <div className="space-y-3 print:hidden" aria-live="polite">
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={print}><Printer className="h-4 w-4" aria-hidden="true" /> Print / Save as PDF</Button>
            {canSave && <Button type="button" variant="secondary" onClick={save} disabled={pending} aria-busy={pending}><Save className="h-4 w-4" aria-hidden="true" /> {pending ? "Saving…" : "Save draft"}</Button>}
            {canSave && <Button type="button" variant="ghost" onClick={reset} disabled={pending}>Start again</Button>}
          </div>
          {!canSave && <Notice tone="warn">Saving drafts is not switched on yet. You can still print or save as PDF.</Notice>}
          {result && <Notice tone={result.ok ? "success" : "error"}>{result.message}</Notice>}
          <Card>
            <h2 className="text-base font-bold">Checker (simple rules, not AI)</h2>
            {check.mustFix.length === 0 && check.tips.length === 0 && <p className="mt-2 text-sm text-mint-700">Looks good. Print it and upload the PDF on your Profile.</p>}
            {check.mustFix.map((m) => <p key={m} className="mt-2 flex gap-2 text-sm text-rose-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span><span className="font-semibold">Must fix:</span> {m}</span></p>)}
            {check.tips.map((m) => <p key={m} className="mt-2 flex gap-2 text-sm text-ink-700"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" /><span>{m}</span></p>)}
          </Card>
        </div>
        <ResumePreview draft={d} />
      </div>
    </div>
  );
}
