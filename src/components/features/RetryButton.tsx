"use client";

import { Button } from "@/components/ui/Button";

export function RetryButton() {
  return <Button type="button" onClick={() => window.location.reload()}>Try again</Button>;
}
