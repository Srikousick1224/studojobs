"use client";

import { useEffect } from "react";
import { recordJobViewAction } from "@/lib/analytics/actions";

/** Counts one view per browser tab per listing, after the page has shown. Sends only the listing id. */
export function ViewBeacon({ jobId }: { jobId: string }) {
  useEffect(() => {
    const key = `studojob-viewed:${jobId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      /* private mode: still count once per page load */
    }
    void recordJobViewAction(jobId);
  }, [jobId]);
  return null;
}
