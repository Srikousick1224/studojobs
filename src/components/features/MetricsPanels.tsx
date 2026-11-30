import { CheckCircle2, CircleHelp, Minus, Target, TrendingDown, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/Card";
import {
  ASSESSMENT_TEXT, DIRECTION_TEXT, METRICS, UNIT_TEXT, assess, detailOf, direction, formatDay, formatValue,
  type Direction, type MetricDef, type Metrics, type SavedWeek,
} from "@/lib/admin/metrics-core";
import { cn } from "@/lib/utils";

/** Server components. Every state is words plus an icon, never colour alone. */

const STATE_STYLE = {
  at_goal: { Icon: CheckCircle2, cls: "text-mint-700" },
  not_at_goal: { Icon: Target, cls: "text-amber-800" },
  no_data: { Icon: CircleHelp, cls: "text-ink-600" },
} as const;

const DIRECTION_STYLE: Record<Direction, { Icon: typeof Minus; cls: string }> = {
  improving: { Icon: TrendingUp, cls: "text-mint-700" },
  worsening: { Icon: TrendingDown, cls: "text-rose-700" },
  flat: { Icon: Minus, cls: "text-ink-600" },
  not_enough: { Icon: CircleHelp, cls: "text-ink-600" },
};

export function DirectionLabel({ value }: { value: Direction }) {
  const { Icon, cls } = DIRECTION_STYLE[value];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", cls)}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {DIRECTION_TEXT[value]}
    </span>
  );
}

export function MetricCard({ def, metrics, weeks, featured = false }: { def: MetricDef; metrics: Metrics; weeks: SavedWeek[]; featured?: boolean }) {
  const value = metrics[def.id].value;
  const state = assess(def, value);
  const { Icon, cls } = STATE_STYLE[state];
  const unit = UNIT_TEXT[def.unit];
  const detail = detailOf(metrics, def.id);
  const dir = direction(weeks.map((w) => w.metrics?.[def.id].value ?? null), def.better);
  return (
    <Card role="group" className={cn(featured && "sm:col-span-2 xl:col-span-3 ring-2 ring-brand-200")} aria-labelledby={`metric-${def.id}`}>
      <h2 id={`metric-${def.id}`} className="text-sm font-bold text-ink-700">
        <span className="text-ink-600">{def.number} · </span>{def.title}
      </h2>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-2 text-ink-900">
        {value === null ? (
          <span className="text-xl font-bold text-ink-600">{formatValue(def.unit, null)}</span>
        ) : (
          <>
            <span className="text-4xl font-extrabold tracking-tight">{formatValue(def.unit, value)}</span>
            {unit && def.unit !== "percent" && <span className="text-sm text-ink-600">{unit}</span>}
          </>
        )}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
        <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap font-semibold", cls)}>
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          {ASSESSMENT_TEXT[state]}
        </span>
        <span className="text-ink-600">goal: {def.goalText}</span>
      </p>
      {detail && <p className="mt-2 text-sm text-ink-700">{detail}</p>}
      <p className="mt-2 text-xs text-ink-600">{def.meaning}</p>
      <p className="mt-3 border-t border-ink-100 pt-3 text-xs text-ink-600">
        Direction over your saved weeks: <DirectionLabel value={dir} />
      </p>
    </Card>
  );
}

const cell = (def: MetricDef, v: number | null | undefined) => (v === null || v === undefined ? "–" : formatValue(def.unit, v));

export function SavedWeeksTable({ weeks }: { weeks: SavedWeek[] }) {
  if (weeks.length === 0) {
    return <p className="text-sm text-ink-600">No weeks are saved yet. Press &ldquo;Save this week&rsquo;s numbers&rdquo; once a week, and the direction shows here after the second save.</p>;
  }
  const shown = weeks.slice(-6);
  const noted = shown.filter((w) => w.note);
  return (
    <div className="space-y-4">
      <div role="region" aria-label="Saved weeks, scroll sideways on a small screen" tabIndex={0} className="overflow-x-auto rounded-xl ring-1 ring-ink-100">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <caption className="sr-only">The seven numbers on each day they were saved, oldest first. A dash means the number was not measured that day.</caption>
          <thead className="bg-ink-50 text-xs uppercase tracking-wide text-ink-600">
            <tr>
              <th scope="col" className="px-3 py-2 font-bold">Number</th>
              {shown.map((w) => <th scope="col" key={w.takenOn} className="px-3 py-2 font-bold">{formatDay(w.takenOn)}</th>)}
              <th scope="col" className="px-3 py-2 font-bold">Direction</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {METRICS.map((def) => (
              <tr key={def.id}>
                <th scope="row" className="px-3 py-2 font-semibold text-ink-800">{def.number}. {def.title}</th>
                {shown.map((w) => <td key={w.takenOn} className="px-3 py-2 tabular-nums text-ink-700">{cell(def, w.metrics?.[def.id].value)}</td>)}
                <td className="px-3 py-2"><DirectionLabel value={direction(shown.map((w) => w.metrics?.[def.id].value ?? null), def.better)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {noted.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-ink-800">Your notes</h3>
          <ul className="mt-2 space-y-2 text-sm text-ink-700">
            {noted.map((w) => (
              <li key={w.takenOn}><span className="font-semibold">{formatDay(w.takenOn)}:</span> <span className="whitespace-pre-line break-words">{w.note}</span></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
