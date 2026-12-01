import { LocalizedHeader } from "@/components/layout/LocalizedHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { AuthNav } from "@/components/layout/AuthNav";
import { BackToTop, ScrollProgress } from "@/components/ui/ScrollEffects";
import { CommandPalette } from "@/components/features/CommandPalette";
import { Suspense } from "react";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ScrollProgress />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-lift">
        Skip to content
      </a>
      {/* The placeholder has the header's exact height (4rem bar + 1px border). With `fallback={null}` the header popped in after
          the first paint and pushed the whole page down by 65px (layout shift). */}
      <Suspense fallback={<div aria-hidden="true" className="sticky top-0 z-40 h-[65px] border-b border-ink-100 bg-sand/85" />}>
        <LocalizedHeader desktopAuth={<AuthNav variant="desktop" />} mobileAuth={<AuthNav variant="mobile" />} />
      </Suspense>
      <main id="main" className="flex-1">{children}</main>
      <SiteFooter />
      <BackToTop />
      <CommandPalette />
    </>
  );
}
