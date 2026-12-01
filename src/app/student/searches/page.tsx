import { connection } from "next/server";
import type { Metadata } from "next";
import { BellRing, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, Notice, PageHeader } from "@/components/ui/Misc";
import { deleteSavedSearchAction, openSavedSearchAction, setAlertsAction } from "@/lib/saved-searches/actions";
import { MAX_SAVED_SEARCHES, messageFor, newBadge } from "@/lib/saved-searches/core";
import { listMySavedSearches } from "@/lib/saved-searches/queries";

export const metadata: Metadata = { title: "Saved searches" };

export default async function SavedSearchesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const [{ rows, ready, error }, sp] = await Promise.all([listMySavedSearches(), searchParams]);
  const msg = messageFor(Array.isArray(sp.msg) ? sp.msg[0] : sp.msg);

  return (
    <>
      <PageHeader title="Saved searches" text={`Save up to ${MAX_SAVED_SEARCHES} searches from Find jobs. We show how many new listings match since you last looked. Alerts are shown here and on your dashboard (no e-mails yet).`} />
      {msg && <Notice tone="info">{msg}</Notice>}
      {!ready && <Notice tone="warn">Saved searches are not switched on yet on this server.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {ready && !error && rows.length === 0 ? (
        <EmptyState icon={Search} title="No saved searches yet" text="Search on Find jobs, then press “Save search”." action={<Button href="/jobs">Find jobs</Button>} />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink-100 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-bold text-ink-900">
                  {r.name} {r.newCount > 0 && <Badge tone="mint">{newBadge(r.newCount)}</Badge>}
                </p>
                <p className="text-sm text-ink-500">{r.description}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <form action={openSavedSearchAction}><input type="hidden" name="id" value={r.id} /><Button type="submit" size="sm">Open</Button></form>
                <form action={setAlertsAction}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="alerts" value={r.alerts ? "off" : "on"} />
                  <Button type="submit" size="sm" variant="secondary"><BellRing className="h-4 w-4" aria-hidden="true" /> {r.alerts ? "Alerts on" : "Alerts off"}</Button>
                </form>
                <form action={deleteSavedSearchAction}>
                  <input type="hidden" name="id" value={r.id} />
                  <Button type="submit" size="sm" variant="ghost" aria-label={`Delete ${r.name}`}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
