import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { RetryButton } from "@/components/features/RetryButton";

/** Shown by the service worker when a page is opened without internet. Static: no user data, nothing personal. */
export const metadata: Metadata = { title: "You are offline", robots: { index: false, follow: false } };

export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600"><WifiOff className="h-7 w-7" aria-hidden="true" /></span>
      <h1 className="text-2xl font-bold">You are offline</h1>
      <p className="text-ink-600">StudoJob needs the internet to show jobs and your applications. Check your connection and try again.</p>
      <RetryButton />
    </main>
  );
}
