import { MATCH_DISCLAIMER, type MatchResult } from "@/lib/match/match-core";
import { AiExplain } from "./AiExplain";

/** "Why this match?" under a recommended card. Native <details>: works without JavaScript and with the keyboard. */
/** `ai` is null when AI explanations are not switched on (no key, or migration 027 missing): then no AI button at all. */
export function MatchReasons({ match, ai = null }: { match: MatchResult; ai?: { consent: boolean } | null }) {
  return (
    <details className="mt-2 rounded-xl bg-brand-50/60 px-4 py-2 text-sm ring-1 ring-brand-100">
      <summary className="cursor-pointer font-semibold text-brand-700">
        {match.score}% match · Why this match?
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-700">
        {match.reasons.map((r) => <li key={r}>{r}</li>)}
      </ul>
      {match.missing.length > 0 && <p className="mt-2 text-ink-600"><span className="font-semibold">Skills to learn:</span> {match.missing.join(", ")}</p>}
      <p className="mt-2 text-xs text-ink-500">{MATCH_DISCLAIMER}</p>
      {ai && <AiExplain jobId={match.jobId} consent={ai.consent} />}
    </details>
  );
}
