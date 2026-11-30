import { connection } from "next/server";
import type { Metadata } from "next";
import { ChartColumn, Clock, Eye, Lightbulb, Send } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { BarChart, EmptyState, FunnelBars, Notice, PageHeader, StatCard } from "@/components/ui/Misc";
import { getEmployerAnalytics } from "@/lib/analytics/queries";
import { hoursText } from "@/lib/analytics/core";
import { STATUS_LABEL, type ApplicationStatus } from "@/lib/stage-e/status";

export const metadata: Metadata = { title: "Analytics" };

export default async function EmployerAnalyticsPage() {
  await connection();
  const a = await getEmployerAnalytics();
  if (!a) return null; // the layout already redirects anyone who is not an employer
  return (
    <>
      <PageHeader title="Analytics" text="How your listings are doing over the last 30 days. Numbers only: we never show who viewed a listing." />
      {a.empty ? (
        <EmptyState icon={ChartColumn} title="No listings yet" text="Post a role and its numbers will appear here." />
      ) : (
        <>
          {!a.ready && <Notice tone="warn">View counts and answer times are not switched on yet on this server. Applications are shown.</Notice>}
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard index={0} label="Views (30 days)" value={a.summary.views30 ?? "—"} icon={Eye} />
            <StatCard index={1} label="Applications" value={a.summary.applications} icon={Send} note={a.summary.conversion === null ? undefined : `${a.summary.conversion}% of views`} />
            <StatCard index={2} label="Waiting 7+ days" value={a.summary.waiting7} icon={Clock} />
          </div>
          {a.tips.length > 0 && (
            <Card>
              <h2 className="text-lg font-bold">Tips (simple rules, not AI)</h2>
              {a.tips.map((t) => <p key={t} className="mt-2 flex gap-2 text-sm text-ink-700"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />{t}</p>)}
            </Card>
          )}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="text-lg font-bold">Applications, last 14 days</h2>
              <div className="mt-4"><BarChart data={a.series.map((d) => ({ label: d.day.slice(8), value: d.applications }))} /></div>
            </Card>
            <Card>
              <h2 className="text-lg font-bold">Views, last 14 days</h2>
              {a.series.some((d) => d.views === null) ? <p className="mt-2 text-sm text-ink-500">Not available yet.</p> : <div className="mt-4"><BarChart data={a.series.map((d) => ({ label: d.day.slice(8), value: d.views ?? 0 }))} /></div>}
            </Card>
          </div>
          {a.summary.funnel.length > 0 && (
            <Card>
              <h2 className="text-lg font-bold">Where applications are</h2>
              <div className="mt-4"><FunnelBars rows={a.summary.funnel.map((f) => ({ label: STATUS_LABEL[f.status as ApplicationStatus] ?? f.status, value: f.count }))} /></div>
            </Card>
          )}
          <Card>
            <h2 className="text-lg font-bold">Each listing</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-ink-500"><tr><th className="py-2 font-semibold">Listing</th><th>Views</th><th>Applications</th><th>Views → applied</th><th>Answered</th><th>First answer (median)</th><th>Waiting 7+ days</th></tr></thead>
                <tbody>
                  {a.stats.map((s) => (
                    <tr key={s.id} className="border-t border-ink-100">
                      <td className="py-2 font-semibold text-ink-900">{s.title} <span className="font-normal text-ink-500">({s.status.replace("_", " ")})</span></td>
                      <td>{s.views30 ?? "—"}</td>
                      <td>{s.applications}</td>
                      <td>{s.conversion === null ? "—" : `${s.conversion}%`}</td>
                      <td>{s.answeredPct === null ? "—" : `${s.answeredPct}%`}</td>
                      <td>{hoursText(s.medianHours)}</td>
                      <td>{s.waiting7}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
