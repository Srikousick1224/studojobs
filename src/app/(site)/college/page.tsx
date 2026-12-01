import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CalendarCheck, GraduationCap, School, Send, Trophy } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState, Notice, PageHeader, StatCard } from "@/components/ui/Misc";
import { highlights } from "@/lib/college/core";
import { getMyCollegeDashboards } from "@/lib/college/queries";
import { istTime } from "@/lib/interview-prep/core";

export const metadata: Metadata = { title: "College placement dashboard", robots: { index: false, follow: false } };

async function Dashboards() {
  await connection();
  const { signedIn, ready, views } = await getMyCollegeDashboards();
  if (!signedIn) redirect("/login?next=/college");
  if (!ready) return <Notice tone="warn">College dashboards are not switched on yet.</Notice>;
  if (views.length === 0) return <EmptyState icon={School} title="You are not a placement officer here" text="A StudoJob admin adds placement officers after checking with the college. Contact us from the Contact page." />;
  return (
    <div className="space-y-10">
      {views.map((v) => (
        <section key={v.college.id} aria-label={v.college.name} className="space-y-5">
          <h2 className="text-2xl font-bold">{v.college.name} <span className="text-base font-normal text-ink-500">· {v.college.city}</span></h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard index={0} label="Students sharing" value={v.summary.students} icon={GraduationCap} />
            <StatCard index={1} label="Applications" value={v.summary.applications} icon={Send} note={`${v.summary.appliedStudents} students applied`} />
            <StatCard index={2} label="Interviews" value={v.summary.interviews} icon={CalendarCheck} />
            <StatCard index={3} label="Offers" value={v.summary.selected} icon={Trophy} />
          </div>
          <Card>
            <h3 className="text-lg font-bold">At a glance</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-700">{highlights(v.summary).map((h) => <li key={h}>{h}</li>)}</ul>
          </Card>
          <Card>
            <h3 className="text-lg font-bold">Students who chose to show their name</h3>
            <p className="text-sm text-ink-500">Numbers only. You never see their résumé, cover notes or which companies they applied to.</p>
            {v.named.length === 0 ? <p className="mt-3 text-sm text-ink-500">No student has chosen to show their name yet.</p> : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="text-ink-500"><tr><th className="py-2 font-semibold">Student</th><th>Class of</th><th>Applications</th><th>Interviews</th><th>Offers</th><th>Last applied</th></tr></thead>
                  <tbody>
                    {v.named.map((s) => (
                      <tr key={s.name + (s.lastApplied ?? "")} className="border-t border-ink-100">
                        <td className="py-2 font-semibold text-ink-900">{s.name}</td><td>{s.year ?? "—"}</td><td>{s.applications}</td><td>{s.interviews}</td><td>{s.selected}</td><td>{s.lastApplied ? istTime(s.lastApplied) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </section>
      ))}
    </div>
  );
}

export default function CollegePage() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader title="Placement dashboard" text="How your students are doing on StudoJob. Only students who chose to share appear here." />
      <Suspense fallback={<div className="min-h-[60vh] animate-pulse rounded-2xl bg-ink-100" aria-label="Loading the dashboard" />}>
        <Dashboards />
      </Suspense>
    </div>
  );
}
