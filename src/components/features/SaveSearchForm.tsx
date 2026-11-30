import Link from "next/link";
import { BellPlus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { saveSearchAction } from "@/lib/saved-searches/actions";
import { defaultName, isEmptySearch, jobsUrl, type SearchFilters } from "@/lib/saved-searches/core";
import type { SaveMode } from "@/lib/saved/queries";

/** "Save this search" box on /jobs. Students get the form; visitors a sign-in link; employers and admins nothing. */
export function SaveSearchForm({ filters, mode }: { filters: SearchFilters; mode: SaveMode }) {
  if (mode === "hidden" || isEmptySearch(filters)) return null;
  if (mode === "guest") {
    return (
      <p className="mb-4 text-sm text-ink-600">
        <Link href={`/login?next=${encodeURIComponent(jobsUrl(filters))}`} className="font-semibold text-brand-600 hover:underline">Sign in</Link> to save this search and see new matches on your dashboard.
      </p>
    );
  }
  return (
    <form action={saveSearchAction} className="mb-4 flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink-100 sm:flex-row sm:items-end">
      {Object.entries(filters).map(([k, v]) => <input key={k} type="hidden" name={k} value={v === true ? "1" : String(v)} />)}
      <div className="flex-1"><Input id="save-name" name="name" label="Save this search as" defaultValue={defaultName(filters)} maxLength={60} /></div>
      <Button type="submit" variant="secondary"><BellPlus className="h-4 w-4" aria-hidden="true" /> Save search</Button>
    </form>
  );
}
