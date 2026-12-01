import { CircleCheckBig } from "lucide-react";
import type { Metadata } from "next";
import { Button } from "@/components/ui/Button";

// Not a page to find through a search engine: it only makes sense right after a deletion.
export const metadata: Metadata = { title: "Account deleted", robots: { index: false, follow: false } };

export default function AccountDeleted() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 sm:px-6">
      <div className="rounded-2xl bg-white p-8 text-center shadow-soft ring-1 ring-ink-100">
        <CircleCheckBig className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
        <h1 className="mt-4 text-3xl font-extrabold">Your account has been deleted</h1>
        <p className="mt-3 text-ink-600">
          Your profile, resumes, applications, saved jobs and community posts are gone, and you are signed out on this device.
        </p>
        <p className="mt-3 text-sm text-ink-500">
          We keep only a count of deleted accounts (the date and the type of account), with no name or email address. Backups made before today can
          keep a copy until they expire. Questions? <a href="/contact" className="font-semibold text-brand-700 underline underline-offset-2">Contact us</a>.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button href="/">Back to home</Button>
          <Button href="/register" variant="secondary">Create a new account</Button>
        </div>
      </div>
    </div>
  );
}
