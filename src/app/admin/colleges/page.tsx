import { connection } from "next/server";
import type { Metadata } from "next";
import { School, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState, Notice, PageHeader } from "@/components/ui/Misc";
import { addCollegeAction, addCollegeStaffAction, removeCollegeStaffAction } from "@/lib/college/actions";
import { collegeMessage } from "@/lib/college/core";
import { getCollegesAdmin } from "@/lib/college/queries";

export const metadata: Metadata = { title: "Colleges" };
const field = "h-10 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-ink-200 focus:outline-none focus:ring-2 focus:ring-brand-400";

export default async function CollegesAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const [data, sp] = await Promise.all([getCollegesAdmin(), searchParams]);
  if (!data) return null;
  const msg = collegeMessage(sp.msg);
  return (
    <>
      <PageHeader title="Colleges" text="Add a college and its placement officers. Check by phone or official e-mail that an officer really works there before adding them. Officers only see students who chose to share." />
      {msg && <Notice tone="info">{msg}</Notice>}
      {!data.ready ? (
        <Notice tone="warn">College dashboards are not switched on yet (migration 026).</Notice>
      ) : (
        <>
          <Card>
            <h2 className="text-lg font-bold">Add a college</h2>
            <form action={addCollegeAction} className="mt-4 grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
              <label className="text-xs font-semibold text-ink-700">Name<input name="name" required minLength={3} maxLength={150} className={`${field} mt-1`} /></label>
              <label className="text-xs font-semibold text-ink-700">City<input name="city" required minLength={2} maxLength={80} defaultValue="Bengaluru" className={`${field} mt-1`} /></label>
              <Button type="submit"><School className="h-4 w-4" aria-hidden="true" /> Add</Button>
            </form>
          </Card>
          {data.colleges.length === 0 ? (
            <EmptyState icon={School} title="No colleges yet" text="Add the first college above." />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {data.colleges.map((c) => (
                <Card key={c.id}>
                  <h3 className="font-bold text-ink-900">{c.name}</h3>
                  <p className="text-sm text-ink-500">{c.city}</p>
                  <ul className="mt-3 space-y-2 text-sm">
                    {c.staff.length === 0 && <li className="text-ink-500">No placement officer yet.</li>}
                    {c.staff.map((s) => (
                      <li key={s.userId} className="flex items-center justify-between gap-2">
                        <span>{s.name}</span>
                        <form action={removeCollegeStaffAction}><input type="hidden" name="collegeId" value={c.id} /><input type="hidden" name="userId" value={s.userId} /><Button type="submit" size="sm" variant="ghost">Remove</Button></form>
                      </li>
                    ))}
                  </ul>
                  <form action={addCollegeStaffAction} className="mt-3 flex gap-2">
                    <input type="hidden" name="collegeId" value={c.id} />
                    <input name="email" type="email" required placeholder="officer's StudoJob e-mail" aria-label={`Add an officer to ${c.name}`} className={field} />
                    <Button type="submit" size="sm" variant="secondary"><UserPlus className="h-4 w-4" aria-hidden="true" /> Add</Button>
                  </form>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
