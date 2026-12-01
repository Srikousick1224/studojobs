"use client";

import { useEffect } from "react";
import { shouldRegisterServiceWorker } from "@/lib/pwa/install";

/** Registers /sw.js in production only (in development it would serve stale build files). Failure is harmless. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!shouldRegisterServiceWorker(process.env.NODE_ENV, typeof navigator !== "undefined" && "serviceWorker" in navigator, window.isSecureContext)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => { /* the site works without it */ });
  }, []);
  return null;
}
