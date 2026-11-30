"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Field";
import { saveMetricSnapshotAction } from "@/lib/admin/metrics-actions";
import type { ActionResult } from "@/lib/stage-e/result";

/** Saves today's seven numbers so the page can show the direction over several weeks. */
export function SaveSnapshotForm() {
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setResult(await saveMetricSnapshotAction({ note })));
      }}
      className="space-y-3"
    >
      <Textarea
        id="snapshot-note"
        label="Note for this week (optional)"
        hint="What you learned or changed. Saved with the numbers. Up to 2000 characters."
        value={note}
        maxLength={2000}
        onChange={(e) => setNote(e.target.value)}
        className="min-h-20"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save this week's numbers"}</Button>
        {result && (
          <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-mint-700" : "text-sm text-rose-700"}>{result.message}</p>
        )}
      </div>
    </form>
  );
}
