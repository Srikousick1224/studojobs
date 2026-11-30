"use client";

import { useEffect, useState } from "react";

/** Cycles through short words in the hero headline. The full list is read once by screen readers. */
export function RotatingWord({ words, intervalMs = 2600 }: { words: string[]; intervalMs?: number }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (words.length < 2) return;
    const pref = document.documentElement.getAttribute("data-motion");
    if (pref === "reduce" || (pref !== "full" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % words.length), intervalMs);
    return () => window.clearInterval(id);
  }, [words.length, intervalMs]);

  // All words share one grid cell, so the cell is as wide as the longest word and the headline never reflows when the word changes.
  return (
    <>
      <span className="sr-only">{words.join(", ")}</span>
      <span className="inline-grid" aria-hidden="true">
        {words.map((w, i) => (
          <span key={w} className={i === index ? "animate-word col-start-1 row-start-1" : "invisible col-start-1 row-start-1"}>{w}</span>
        ))}
      </span>
    </>
  );
}
