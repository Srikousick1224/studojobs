import { connection } from "next/server";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Notice, PageHeader } from "@/components/ui/Misc";
import { loadAuditEvents } from "@/lib/admin/audit";
import { describeEvent, formatWhen, parseBefore, shortId, tableLabel } from "@/lib/admin/audit-core";

export const metadata: Metadata = { title: "Audit log" };

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<{ before?: string | string[] }> }) {
  await connection();
  const before = parseBefore((await searchParams).before);
  const result = await loadAuditEvents(before);
  return (
    <>
      <PageHeader title="Audit log" text="What admins changed on people's data, newest first. Times are in UTC." />
      <Notice>
        This shows changes that signed-in admins made. It does <strong>not</strong> show what an admin only looked at, or changes made directly in the Supabase console.
        Only the names of changed fields are kept, never what was written in them. A status such as &ldquo;pending review → published&rdquo; is the one thing shown as a value.
      </Notice>

      {result.status === "not_installed" && (
        <Notice tone="warn">This page needs database update 016, which is not applied to this database yet. Until it is, admin actions are not being recorded.</Notice>
      )}
      {result.status === "error" && <Notice tone="error">{result.message}</Notice>}

      {result.status === "ok" && (
        <section aria-labelledby="events-heading">
          <Card>
            <h2 id="events-heading" className="text-lg font-bold">{before === null ? "Latest events" : "Older events"}</h2>
            {result.skipped > 0 && (
              <p className="mt-2 text-sm font-semibold text-amber-800">{result.skipped} {result.skipped === 1 ? "event" : "events"} on this page could not be read (the database sent an unexpected shape).</p>
            )}
            {result.events.length === 0 ? (
              <p className="mt-3 text-sm text-ink-600">{before === null ? "Nothing has been recorded yet. Every approval, rejection, suspension or edit an admin makes will appear here." : "Nothing older."}</p>
            ) : (
              <ol className="mt-4 divide-y divide-ink-100" aria-label="Audit events">
                {result.events.map((e) => (
                  <li key={e.id} className="py-3 text-sm">
                    <p className="font-semibold text-ink-900">{describeEvent(e)}</p>
                    <p className="mt-0.5 text-ink-600">
                      <time dateTime={e.at}>{formatWhen(e.at)}</time> · by {e.actor_name ?? `admin ${shortId(e.actor_id)}`} · {tableLabel(e.target_table)} <span className="font-mono text-xs">{shortId(e.target_id)}</span>
                    </p>
                  </li>
                ))}
              </ol>
            )}
            <nav aria-label="Pages" className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
              {before !== null && <Link href="/admin/audit" className="text-brand-600 hover:underline">← Newest events</Link>}
              {result.next !== null && <Link href={`/admin/audit?before=${result.next}`} className="text-brand-600 hover:underline">Older events →</Link>}
            </nav>
          </Card>
        </section>
      )}
    </>
  );
}
