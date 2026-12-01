/* StudoJob service worker (Group 2 item 7, installable phone app).
 * What it does, on purpose small:
 *  - stores a plain-HTML offline page (no JavaScript, so nothing else is needed offline) and the app icons when installed;
 *  - build files (/_next/static/*) and icons: cache first (they never change once built), max 150 files;
 *  - page visits: always the network; only when there is no internet it shows the stored "/offline.html" page.
 *  (v2, 2026-11-30: v1 stored the Next.js /offline page, whose JavaScript was not stored, so it crashed a second later.)
 * It NEVER stores pages, data, API answers or form posts, so nothing personal is kept on the phone.
 */
const VERSION = "studojob-v2";
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png"];
const MAX_ENTRIES = 150;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("studojob-") && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isStaticAsset(url) {
  return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
    await trim(cache);
  }
  return response;
}

async function networkFirstPage(request) {
  try {
    return await fetch(request);
  } catch (err) {
    const cache = await caches.open(VERSION);
    const offline = await cache.match(OFFLINE_URL);
    if (offline) return offline;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return; // form posts and Server Actions go straight to the network
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // other sites (Supabase) are never touched
  if (request.mode === "navigate") { event.respondWith(networkFirstPage(request)); return; }
  if (isStaticAsset(url)) event.respondWith(cacheFirst(request));
  // everything else (RSC data, /api/*, images from storage): the browser's normal network request
});
