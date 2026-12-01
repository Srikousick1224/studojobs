import { connection } from "next/server";
import type { Metadata } from "next";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, Notice, PageHeader } from "@/components/ui/Misc";
import { featureJobAction, unfeatureJobAction } from "@/lib/featured/actions";
import { getFeaturedAdmin } from "@/lib/featured/queries";
import { istTime } from "@/lib/interview-prep/core";

export const metadata: Metadata = { title: "Featured listings" };

const MSG: Record<string, string> = { featured: "Listing featured.", removed: "Feature removed.", invalid: "Choose a listing and 1-60 days.", failed: "That did not work. Only published, open listings can be featured." };
const field = "h-10 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-ink-200 focus:outline-none focus:ring-2 focus:ring-brand-400";

export default async function FeaturedAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const [data, sp] = await Promise.all([getFeaturedAdmin(), searchParams]);
  if (!data) return null;
  const msg = typeof sp.msg === "string" ? MSG[sp.msg] : undefined;
  return (
    <>
      <PageHeader title="Featured listings" text="Show a listing at the top of Find jobs for a few days, for example after an employer paid an invoice. Online payment is not connected yet (decision P). Students never pay." />
      {msg && <Notice tone="info">{msg}</Notice>}
      {!data.ready ? (
        <Notice tone="warn">Featured listings are not switched on yet (migration 025).</Notice>
      ) : (
        <>
          <Card>
            <h2 className="text-lg font-bold">Feature a listing</h2>
            <form action={featureJobAction} className="mt-4 grid gap-3 sm:grid-cols-[2fr_110px_2fr_auto] sm:items-end">
              <label className="text-xs font-semibold text-ink-700">Published listing
                <select name="jobId" required className={`${field} mt-1`}>
                  {data.candidates.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-ink-700">Days
                <input name="days" type="number" min={1} max={60} defaultValue={7} required className={`${field} mt-1`} />
              </label>
              <label className="text-xs font-semibold text-ink-700">Private note (admins only)
                <input name="note" maxLength={200} placeholder="e.g. Invoice 2026-014 paid" className={`${field} mt-1`} />
              </label>
              <Button type="submit"><Star className="h-4 w-4" aria-hidden="true" /> Feature</Button>
            </form>
          </Card>
          {data.rows.length === 0 ? (
            <EmptyState icon={Star} title="Nothing featured" text="Featured listings appear here with their end date." />
          ) : (
            <ul className="space-y-3">
              {data.rows.map((r) => (
                <li key={r.jobId} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink-100">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-bold text-ink-900">{r.title} <Badge tone={r.active ? "mint" : "neutral"}>{r.active ? "Showing" : "Ended"}</Badge></p>
                    <p className="text-sm text-ink-500">Until {istTime(r.until)} (India time){r.note ? ` · ${r.note}` : ""}</p>
                  </div>
                  <form action={unfeatureJobAction}><input type="hidden" name="jobId" value={r.jobId} /><Button type="submit" size="sm" variant="ghost">Remove</Button></form>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
