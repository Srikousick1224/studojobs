"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/Button";

/** Copies a block of text. Falls back to selecting the linked text box when the browser blocks the clipboard. */
export function CopyTextButton({ text, targetId, label = "Copy" }: { text: string; targetId?: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      const box = targetId ? (document.getElementById(targetId) as HTMLTextAreaElement | null) : null;
      if (box) { box.focus(); box.select(); }
      setState("failed");
    }
    setTimeout(() => setState("idle"), 3000);
  }
  return (
    <span className="inline-flex items-center gap-3">
      <Button type="button" size="sm" variant="secondary" onClick={copy}>
        {state === "copied" ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        {label}
      </Button>
      <span role="status" className="text-xs text-ink-600">
        {state === "copied" ? "Copied." : state === "failed" ? "Your browser blocked copying. The text is selected: press Ctrl+C." : ""}
      </span>
    </span>
  );
}
