import { CalendarClock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ActionButton } from "@/components/features/ActionButton";
import { runDailyJobsAction } from "@/lib/admin/daily-jobs-actions";
import type { DailyRun } from "@/lib/admin/daily-jobs";
import { istTime } from "@/lib/interview-prep/core";

/** Daily jobs: closes listings past their deadline and reminds employers about waiting students. */
export function DailyJobsCard({ ready, runs }: { ready: boolean; runs: DailyRun[] }) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold"><CalendarClock className="h-5 w-5 text-brand-600" aria-hidden="true" /> Daily jobs</h2>
          <p className="mt-1 max-w-xl text-sm text-ink-500">Closes listings whose deadline passed and reminds employers when students have waited 7+ days. Runs automatically once pg_cron is switched on; you can also run it now.</p>
        </div>
        {ready && <ActionButton action={runDailyJobsAction} payload={{}} label="Run now" variant="secondary" />}
      </div>
      {!ready ? (
        <p className="mt-3 text-sm text-ink-500">Not switched on yet (migration 023).</p>
      ) : runs.length === 0 ? (
        <p className="mt-3 text-sm text-ink-500">It has not run yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-ink-100 text-sm">
          {runs.slice(0, 5).map((r) => (
            <li key={r.ranAt} className="flex flex-wrap justify-between gap-2 py-2">
              <span className="text-ink-700">{istTime(r.ranAt)} · {r.byAdmin ? "by an admin" : "automatic"}</span>
              <span className="text-ink-500">{r.closed} closed · {r.reminders} reminders</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
