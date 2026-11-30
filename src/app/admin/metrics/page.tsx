import { connection } from "next/server";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { control } from "@/components/ui/Field";
import { Notice, PageHeader } from "@/components/ui/Misc";
import { CopyTextButton } from "@/components/features/CopyTextButton";
import { MetricCard, SavedWeeksTable } from "@/components/features/MetricsPanels";
import { SaveSnapshotForm } from "@/components/features/SaveSnapshotForm";
import { loadAdminMetrics } from "@/lib/admin/metrics";
import { METRICS, metric1Alarm, weeklyNoteText } from "@/lib/admin/metrics-core";

export const metadata: Metadata = { title: "Weekly numbers" };

export default async function AdminMetricsPage() {
  await connection();
  const result = await loadAdminMetrics();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="Weekly numbers" text="The seven numbers from the plan. Read them once a week, save them, and write them in one note." />
      <Notice>
        Under 100 students a number moves by chance, so look for the direction over about 3 weeks, not a one-day jump. Never celebrate sign-ups alone: a student who signed up and never applied is a warning, not a win. The goals are a first proposal for the beta, not facts.
      </Notice>

      {result.status === "not_installed" && (
        <Notice tone="warn">
          This page needs database update 014, which is not applied to this database yet. Until it is, you can run the saved queries in the <code>supabase/metrics</code> folder in the Supabase SQL editor. They give approximate answers for numbers 1 and 6.
        </Notice>
      )}
      {result.status === "error" && <Notice tone="error">{result.message}</Notice>}

      {result.status === "ok" && (() => {
        const { metrics, weeks } = result;
        const note = weeklyNoteText(metrics, today);
        const oldestHours = metrics.m6.oldest_waiting_hours;
        const overdue = oldestHours !== null && oldestHours >= 24;
        return (
          <>
            {metric1Alarm(weeks, metrics.m1.value, today) && (
              <Notice tone="warn">
                Replied applications have stayed under 30% for a month. The plan says: stop adding features and fix the supply side first, with more verified employers and faster replies.
              </Notice>
            )}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {METRICS.map((def) => <MetricCard key={def.id} def={def} metrics={metrics} weeks={weeks} featured={def.id === "m1"} />)}
            </div>

            <section aria-labelledby="waiting-now"><Card>
              <h2 id="waiting-now" className="text-lg font-bold">Waiting for a moderator now</h2>
              <ul className="mt-3 space-y-1 text-sm text-ink-700">
                <li>
                  <span className="font-semibold">{metrics.m6.waiting_now}</span> {metrics.m6.waiting_now === 1 ? "listing" : "listings"} waiting
                  {oldestHours !== null && <> (the oldest for {oldestHours.toFixed(1)} hours)</>}
                </li>
                <li>
                  <span className="font-semibold">{metrics.companies_waiting.count}</span> company {metrics.companies_waiting.count === 1 ? "verification" : "verifications"} waiting
                  {metrics.companies_waiting.oldest_days !== null && <> (the oldest for {metrics.companies_waiting.oldest_days.toFixed(1)} days)</>}
                </li>
              </ul>
              {overdue && <p className="mt-2 text-sm font-semibold text-amber-800">A listing has waited 24 hours or more. Review the oldest first.</p>}
              <p className="mt-3 text-sm"><Link href="/admin/moderation" className="font-semibold text-brand-600 hover:underline">Open the review queue →</Link></p>
            </Card></section>

            <section aria-labelledby="saved-weeks"><Card>
              <h2 id="saved-weeks" className="text-lg font-bold">Saved weeks</h2>
              <p className="mt-1 text-sm text-ink-600">Saving stores today&rsquo;s seven numbers. Saving again the same day replaces them.</p>
              <div className="mt-4"><SaveSnapshotForm /></div>
              <div className="mt-6"><SavedWeeksTable weeks={weeks} /></div>
            </Card></section>

            <section aria-labelledby="weekly-note"><Card>
              <h2 id="weekly-note" className="text-lg font-bold">Your weekly note</h2>
              <p className="mt-1 text-sm text-ink-600">The numbers above as plain text. Copy it into your own notes and answer the two questions at the bottom, even when the numbers are bad.</p>
              <label htmlFor="weekly-note-text" className="sr-only">Weekly note text</label>
              <textarea id="weekly-note-text" readOnly rows={Math.min(24, note.split("\n").length + 1)} defaultValue={note} className={`${control} mt-3 font-mono text-xs`} />
              <div className="mt-3"><CopyTextButton text={note} targetId="weekly-note-text" label="Copy the note" /></div>
            </Card></section>
          </>
        );
      })()}
    </>
  );
}
