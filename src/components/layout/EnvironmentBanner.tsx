import { appEnvironment, bannerText } from "@/lib/app-env";

/**
 * A thin warning bar on every page of a staging, preview or local copy. Production renders nothing at all.
 * It is plain text (no link, no button), so it adds nothing to the keyboard tab order.
 */
export function EnvironmentBanner() {
  const env = appEnvironment();
  const text = bannerText(env);
  if (!text) return null;
  return (
    <div role="note" aria-label="Which copy of StudoJob this is" data-environment={env} className="bg-amber-100 px-4 py-1.5 text-center text-xs font-semibold text-amber-900">
      {text}
    </div>
  );
}
