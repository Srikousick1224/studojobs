import { School } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Misc";
import { shareWithCollegeAction, stopSharingAction } from "@/lib/college/actions";
import type { College } from "@/lib/college/queries";

/** A student's choice to share progress with their college's placement office. Off unless they turn it on. */
export function CollegeConsentCard({ colleges, consent, message }: { colleges: College[]; consent: { collegeId: string; shareName: boolean } | null; message: string | null }) {
  const current = consent ? colleges.find((c) => c.id === consent.collegeId) : null;
  return (
    <Card>
      <div id="college" className="scroll-mt-24">
        <h2 className="flex items-center gap-2 text-lg font-bold"><School className="h-5 w-5 text-brand-600" aria-hidden="true" /> Share progress with my college</h2>
        <p className="mt-1 text-sm text-ink-600">Your college&apos;s placement office can then see numbers: how many applications, interviews and offers you have. Never your résumé, cover notes or which companies. You can stop at any time.</p>
        {message && <div className="mt-3"><Notice tone="info">{message}</Notice></div>}
        {colleges.length === 0 ? (
          <p className="mt-3 text-sm text-ink-500">No college has joined StudoJob yet.</p>
        ) : (
          <form action={shareWithCollegeAction} className="mt-4 space-y-3">
            <label className="block text-xs font-semibold text-ink-700">My college
              <select name="collegeId" defaultValue={consent?.collegeId ?? ""} required className="mt-1 h-10 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-ink-200">
                <option value="" disabled>Choose your college</option>
                {colleges.map((c) => <option key={c.id} value={c.id}>{c.name}, {c.city}</option>)}
              </select>
            </label>
            <label className="flex items-start gap-3 text-sm text-ink-800">
              <input type="checkbox" name="shareName" defaultChecked={consent?.shareName ?? false} className="mt-0.5 h-4 w-4 accent-brand-500" />
              Also show my name (otherwise I am counted, but not named)
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm">{consent ? "Save" : "Start sharing"}</Button>
            </div>
          </form>
        )}
        {consent && (
          <form action={stopSharingAction} className="mt-3 flex flex-wrap items-center gap-3 text-sm text-ink-600">
            <span>Sharing with {current ? current.name : "your college"}{consent.shareName ? ", with your name" : ", without your name"}.</span>
            <Button type="submit" size="sm" variant="ghost">Stop sharing</Button>
          </form>
        )}
      </div>
    </Card>
  );
}
