import type { MetadataRoute } from "next";
import { allowsSearchEngines, appEnvironment } from "@/lib/app-env";
import { getSiteUrl } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  // A staging, preview or local copy asks every crawler to stay out of the whole site (no sitemap either).
  if (!allowsSearchEngines(appEnvironment())) return { rules: [{ userAgent: "*", disallow: "/" }] };
  const base = getSiteUrl();
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/student", "/employer", "/admin", "/auth", "/login", "/register"] }],
    ...(base ? { sitemap: `${base}/sitemap.xml` } : {}),
  };
}
