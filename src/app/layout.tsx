import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";
import { AppearanceSync } from "@/components/features/AppearanceSync";
import { FxLayer } from "@/components/features/FxLayer";
import { EnvironmentBanner } from "@/components/layout/EnvironmentBanner";
import { ServiceWorkerRegister } from "@/components/features/ServiceWorkerRegister";
import { allowsSearchEngines, appEnvironment } from "@/lib/app-env";
import { INIT_SCRIPT } from "@/lib/appearance/settings";

export const metadata: Metadata = {
  title: {
    default: "StudoJob — Your first real opportunity",
    template: "%s · StudoJob",
  },
  description:
    "StudoJob connects students and fresh graduates with internships, entry-level jobs and employers who want to hire beginners.",
  // A staging, preview or local copy must never be found through a search engine.
  ...(allowsSearchEngines(appEnvironment()) ? {} : { robots: { index: false, follow: false } }),
  // Installable app (PWA): Apple devices read these; others read /manifest.webmanifest.
  appleWebApp: { capable: true, title: "StudoJob", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#faf8f4",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <AppearanceSync />
        <FxLayer />
        <EnvironmentBanner />
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
