import type { ReactNode } from "react";
import { getLang } from "@/lib/i18n/server";
import { SiteHeader } from "./SiteHeader";

/** Reads the chosen language on the server (inside the layout's Suspense) so the header is right from the first paint. */
export async function LocalizedHeader(props: { desktopAuth: ReactNode; mobileAuth: ReactNode }) {
  return <SiteHeader {...props} lang={await getLang()} />;
}
