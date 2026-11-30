import { CheckCircle2, CircleHelp, Square, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { jobTypeLabel, payLabel, workModeLabel } from "@/lib/stage-e/format";
import type { ChecklistItem, Signal } from "@/lib/trust/signals";

/**
 * Panels for the moderator. Server components: no state, nothing to hydrate.
 * Every state is written in words as well as colour or icon, so nothing depends on seeing colour.
 */

const LEVEL = {
  high: { label: "Check first", tone: "rose" },
  medium: { label: "Look closer", tone: "amber" },
  low: { label: "Note", tone: "neutral" },
} as const;

export function SignalList({ signals, subject }: { signals: Signal[]; subject: "listing" | "company" }) {
  return (
    <div className="rounded-xl bg-ink-50 p-4 ring-1 ring-ink-100">
      <p className="text-xs font-bold uppercase tracking-wide text-ink-600">Automatic checks · hints, not verdicts</p>
      {signals.length === 0 ? (
        <p className="mt-2 text-sm text-ink-600">
          No automatic red flags found. That does not prove the {subject} is genuine: read it yourself before you decide.
        </p>
      ) : (
        <ul className="mt-3 space-y-3" aria-label={`Red flags in this ${subject}`}>
          {signals.map((s) => (
            <li key={s.id} className="flex gap-3">
              <Badge tone={LEVEL[s.level].tone} className="mt-0.5 h-fit w-24 shrink-0 justify-center">{LEVEL[s.level].label}</Badge>
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-ink-800">{s.title}</p>
                <p className="text-ink-600">{s.detail}</p>
                {s.evidence && (
                  <p className="mt-1 break-words text-xs text-ink-600">
                    Found: <span className="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-ink-800">{s.evidence}</span>
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const STATE = {
  pass: { label: "Passed", Icon: CheckCircle2, cls: "text-mint-700" },
  fail: { label: "Failed", Icon: XCircle, cls: "text-rose-700" },
  unknown: { label: "Cannot tell", Icon: CircleHelp, cls: "text-amber-800" },
  todo: { label: "You do this", Icon: Square, cls: "text-ink-600" },
} as const;

export function VerificationChecklist({ items }: { items: ChecklistItem[] }) {
  return (
    <div className="rounded-xl bg-ink-50 p-4 ring-1 ring-ink-100">
      <p className="text-xs font-bold uppercase tracking-wide text-ink-600">Verification checklist</p>
      <ul className="mt-3 space-y-3" aria-label="Verification checklist">
        {items.map((i) => {
          const S = STATE[i.state];
          return (
            <li key={i.id} className="flex gap-3 text-sm">
              <S.Icon className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${S.cls}`} aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-semibold text-ink-800">
                  {i.label} <span className={`text-xs font-bold ${S.cls}`}>({S.label}{i.kind === "auto" ? ", checked by the computer" : ""})</span>
                </p>
                {i.detail && <p className="break-words text-ink-600">{i.detail}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-ink-600">Approve only when the items marked &ldquo;You do this&rdquo; are done. Write what you checked in your own records.</p>
    </div>
  );
}

const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

function Bullets({ title, items }: { title: string; items?: string[] }) {
  if (!items || items.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-wide text-ink-600">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {items.map((x, idx) => (
          <li key={`${idx}-${x.slice(0, 20)}`} className="break-words">{x}</li>
        ))}
      </ul>
    </div>
  );
}

export interface ReviewableListing {
  type: string;
  work_mode?: string;
  employment?: string;
  level?: string;
  location: string;
  is_paid?: boolean;
  pay_min?: number | string | null;
  pay_max?: number | string | null;
  pay_period?: string | null;
  pay_currency?: string;
  application_deadline?: string | null;
  summary?: string;
  responsibilities?: string[];
  requirements?: string[];
  perks?: string[];
  content_version?: number;
}

/** The complete text a student would read. A moderator approves exactly this version, so it is shown in full. */
export function ListingFullText({ job, open }: { job: ReviewableListing; open: boolean }) {
  const facts: [string, string][] = [
    ["Type", jobTypeLabel(job.type)],
    ...(job.work_mode ? ([["Work mode", workModeLabel(job.work_mode)]] as [string, string][]) : []),
    ...(job.employment ? ([["Employment", cap(job.employment.replace("_", " "))]] as [string, string][]) : []),
    ...(job.level ? ([["Level", cap(job.level)]] as [string, string][]) : []),
    ["Location", job.location],
    ...(job.is_paid !== undefined
      ? ([["Pay", payLabel({ is_paid: job.is_paid, pay_min: job.pay_min ?? null, pay_max: job.pay_max ?? null, pay_period: job.pay_period ?? null, pay_currency: job.pay_currency ?? "INR" })]] as [string, string][])
      : []),
    ...(job.application_deadline ? ([["Apply by", new Date(job.application_deadline).toISOString().slice(0, 10)]] as [string, string][]) : []),
  ];
  return (
    <details open={open} className="rounded-xl ring-1 ring-ink-200">
      <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold text-ink-800">
        Read the full listing{job.content_version ? ` (version ${job.content_version})` : ""}
      </summary>
      <div className="space-y-4 px-4 pb-4 text-sm text-ink-700">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs font-bold uppercase tracking-wide text-ink-600">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
        </dl>
        {job.summary && (
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-ink-600">Summary</p>
            <p className="mt-1 whitespace-pre-line break-words">{job.summary}</p>
          </div>
        )}
        <Bullets title="Responsibilities" items={job.responsibilities} />
        <Bullets title="Requirements" items={job.requirements} />
        <Bullets title="Perks" items={job.perks} />
        <p className="text-xs text-ink-600">
          Publishing approves exactly this text{job.content_version ? ` (version ${job.content_version})` : ""}. If the employer edits it later, it comes back for review.
        </p>
      </div>
    </details>
  );
}
