import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { SearchX } from "lucide-react";
import { LiveJobCard } from "@/components/features/LiveJobCard";
import { SaveSearchForm } from "@/components/features/SaveSearchForm";
import { normalizeFilters } from "@/lib/saved-searches/core";
import { listFeaturedJobs } from "@/lib/featured/queries";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { EmptyState, Notice, PageHeader } from "@/components/ui/Misc";
import { listCategories, PAGE_SIZE, searchPublicJobs } from "@/lib/stage-e/job-queries";
import { getSaveState } from "@/lib/saved/queries";
import { t, tCount } from "@/lib/i18n/dict";
import { getLang } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Find jobs and internships" };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function Results({ searchParams }: { searchParams: Promise<Params> }) {
  await connection();
  const [params, lang] = await Promise.all([searchParams, getLang()]);
  const page = Math.max(1, parseInt(one(params.page), 10) || 1);
  const filters = {
    q: one(params.q),
    type: one(params.type),
    mode: one(params.mode),
    level: one(params.level),
    location: one(params.location),
    category: one(params.category),
    paid: one(params.paid) === "1",
  };
  const noFilters = !Object.values(filters).some(Boolean) && page === 1;
  const [{ rows, total, error, fuzzy }, categories, featured] = await Promise.all([searchPublicJobs({ ...filters, page }), listCategories(), noFilters ? listFeaturedJobs() : Promise.resolve([])]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const save = await getSaveState(rows.map((r) => r.id));

  const queryFor = (p: number) => {
    const sp = new URLSearchParams();
    const pairs: [string, string][] = [["q", filters.q], ["type", filters.type], ["mode", filters.mode], ["level", filters.level], ["location", filters.location], ["category", filters.category]];
    for (const [k, v] of pairs) if (v) sp.set(k, v);
    if (filters.paid) sp.set("paid", "1");
    if (p > 1) sp.set("page", String(p));
    const s = sp.toString();
    return s ? `/jobs?${s}` : "/jobs";
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[280px_1fr]">
      <form action="/jobs" method="GET" className="space-y-4 rounded-2xl bg-white p-5 shadow-soft ring-1 ring-ink-100 lg:sticky lg:top-24 lg:self-start">
        <Input id="q" name="q" label={t(lang, "f.search")} type="search" defaultValue={filters.q} placeholder={t(lang, "f.searchHint")} />
        <Select id="type" name="type" label={t(lang, "f.type")} defaultValue={filters.type}>
          <option value="">{t(lang, "f.allTypes")}</option>
          <option value="job">{t(lang, "f.jobs")}</option>
          <option value="internship">{t(lang, "f.internships")}</option>
          <option value="freelance">{t(lang, "f.freelance")}</option>
        </Select>
        <Select id="mode" name="mode" label={t(lang, "f.mode")} defaultValue={filters.mode}>
          <option value="">{t(lang, "f.any")}</option>
          <option value="remote">{t(lang, "f.remote")}</option>
          <option value="hybrid">{t(lang, "f.hybrid")}</option>
          <option value="onsite">{t(lang, "f.onsite")}</option>
        </Select>
        <Select id="level" name="level" label={t(lang, "f.level")} defaultValue={filters.level}>
          <option value="">{t(lang, "f.any")}</option>
          <option value="internship">{t(lang, "f.lvl.internship")}</option>
          <option value="entry">{t(lang, "f.lvl.entry")}</option>
          <option value="graduate">{t(lang, "f.lvl.graduate")}</option>
          <option value="junior">{t(lang, "f.lvl.junior")}</option>
        </Select>
        <Select id="category" name="category" label={t(lang, "f.category")} defaultValue={filters.category}>
          <option value="">{t(lang, "f.anyCategory")}</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>{c.name}</option>
          ))}
        </Select>
        <Input id="location" name="location" label={t(lang, "f.location")} defaultValue={filters.location} placeholder={t(lang, "f.locationHint")} />
        <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold text-ink-800">
          <input type="checkbox" name="paid" value="1" defaultChecked={filters.paid} className="h-4.5 w-4.5 rounded accent-brand-500" />
          {t(lang, "f.paid")}
        </label>
        <Button type="submit" className="w-full">{t(lang, "f.apply")}</Button>
        <Link href="/jobs" className="block text-center text-sm font-semibold text-ink-500 hover:text-brand-600">{t(lang, "f.clear")}</Link>
      </form>

      <section aria-label="Results">
        {error && <Notice tone="error">{error}</Notice>}
        {!error && (
          <p className="mb-4 text-sm font-semibold text-ink-600" aria-live="polite">
            {tCount(lang, total)}
          </p>
        )}
        {!error && <SaveSearchForm filters={normalizeFilters(filters)} mode={save.mode} />}
        {featured.length > 0 && (
          <section aria-label="Featured listings" className="mb-6 rounded-2xl bg-amber-50/60 p-4 ring-1 ring-amber-200">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-amber-800"><Star className="h-4 w-4" aria-hidden="true" /> Featured <span className="font-normal text-amber-700">· paid promotion by the employer</span></h2>
            <div className="grid gap-4 xl:grid-cols-2">{featured.map((j) => <LiveJobCard key={`f-${j.id}`} job={j} saveMode={save.mode} saved={save.saved.has(j.id)} lang={lang} />)}</div>
          </section>
        )}
        {!error && fuzzy && rows.length > 0 && (
          <div className="mb-4">
            <Notice tone="info">No exact matches for “{filters.q.trim().slice(0, 100)}”. Showing close matches.</Notice>
          </div>
        )}
        {!error && rows.length === 0 && (
          <EmptyState
            icon={SearchX}
            title={total === 0 && !Object.values(filters).some(Boolean) ? "No opportunities published yet" : "Nothing matches yet"}
            text="Try removing a filter or searching a broader skill like “Python” or “design”."
            action={<Link href="/jobs" className="text-sm font-semibold text-brand-600 hover:underline">Clear filters</Link>}
          />
        )}
        <div className="grid gap-4 xl:grid-cols-2">
          {rows.map((j) => (
            <LiveJobCard key={j.id} job={j} saveMode={save.mode} saved={save.saved.has(j.id)} lang={lang} />
          ))}
        </div>
        {pages > 1 && (
          <nav aria-label="Pagination" className="mt-8 flex items-center justify-between text-sm">
            {page > 1 ? <Link href={queryFor(page - 1)} className="font-semibold text-brand-600 hover:underline">← Previous</Link> : <span />}
            <span className="text-ink-500">Page {page} of {pages}</span>
            {page < pages ? <Link href={queryFor(page + 1)} className="font-semibold text-brand-600 hover:underline">Next →</Link> : <span />}
          </nav>
        )}
      </section>
    </div>
  );
}

async function JobsHeading() {
  const lang = await getLang();
  return <PageHeader title={t(lang, "jobs.title")} text={t(lang, "jobs.text")} />;
}

export default function JobsPage({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <Suspense fallback={<PageHeader title={t("en", "jobs.title")} text={t("en", "jobs.text")} />}>
        <JobsHeading />
      </Suspense>
      <Suspense fallback={<div className="min-h-[80vh] animate-pulse rounded-2xl bg-ink-100" aria-label="Loading opportunities" />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
