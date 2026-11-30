import type { MetadataRoute } from "next";

/** Lets phones install StudoJob like an app (Group 2 item 7). Served at /manifest.webmanifest. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "StudoJob — jobs and internships for students",
    short_name: "StudoJob",
    description: "Internships and entry-level jobs from verified employers.",
    id: "/",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    background_color: "#faf8f4",
    theme_color: "#6d4aff",
    lang: "en-IN",
    categories: ["education", "business"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
