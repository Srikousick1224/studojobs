import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import manifest from "../src/app/manifest";
import { shouldRegisterServiceWorker } from "../src/lib/pwa/install";

const ROOT = path.resolve(__dirname, "..");
const SW = fs.readFileSync(path.join(ROOT, "public", "sw.js"), "utf8");

type Res = { ok: boolean; type: string; body: string; clone(): Res };
const res = (body: string, ok = true, type = "basic"): Res => ({ ok, type, body, clone() { return res(body, ok, type); } });

/** A fake browser: caches, fetch and the worker's event listeners. */
function load(network: (url: string) => Res | Error) {
  const stores = new Map<string, Map<string, Res>>();
  const fetched: string[] = [];
  const key = (r: string | { url: string }) => new URL(typeof r === "string" ? r : r.url, "https://studojob.test").href;
  const cacheFor = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name)!;
    return {
      match: async (r: string | { url: string }) => m.get(key(r)),
      put: async (r: { url: string }, v: Res) => { m.set(key(r), v); },
      addAll: async (urls: string[]) => { for (const u of urls) { const v = network(key(u)); if (v instanceof Error) throw v; m.set(key(u), v); } },
      keys: async () => [...m.keys()].map((url) => ({ url })),
      delete: async (r: { url: string }) => m.delete(key(r)),
    };
  };
  const listeners: Record<string, (e: unknown) => void> = {};
  const self = {
    location: { origin: "https://studojob.test" },
    addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const caches = { open: async (n: string) => cacheFor(n), keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) };
  const fetch = async (r: { url: string }) => { fetched.push(r.url); const v = network(r.url); if (v instanceof Error) throw v; return v; };
  vm.runInNewContext(SW, { self, caches, fetch, URL, Promise });
  const run = async (type: string) => { let p: Promise<unknown> = Promise.resolve(); listeners[type]({ waitUntil: (x: Promise<unknown>) => { p = x; } }); await p; };
  const request = async (url: string, opts: { method?: string; mode?: string } = {}) => {
    let answer = null as Promise<Res> | null;
    listeners.fetch({ request: { url: new URL(url, "https://studojob.test").href, method: opts.method ?? "GET", mode: opts.mode ?? "cors" }, respondWith: (p: Promise<Res>) => { answer = p; } });
    return answer;
  };
  return { stores, fetched, run, request };
}

const online = (url: string) => res(`net:${new URL(url).pathname}`);
const offline = () => new Error("no internet");

test("install stores the offline page and icons; activate removes only our old caches", async () => {
  const b = load(online);
  b.stores.set("studojob-old", new Map());
  b.stores.set("someone-else", new Map());
  await b.run("install");
  await b.run("activate");
  const names = [...b.stores.keys()];
  assert.deepEqual(names.sort(), ["someone-else", "studojob-v2"]);
  assert.ok(b.stores.get("studojob-v2")!.has("https://studojob.test/offline.html"));
});

test("a page visit uses the network; without internet it shows the stored offline page", async () => {
  let net: (u: string) => Res | Error = online;
  const b = load((u) => net(u));
  await b.run("install");
  assert.equal((await (await b.request("/student", { mode: "navigate" }))!).body, "net:/student");
  net = offline;
  assert.equal((await (await b.request("/student", { mode: "navigate" }))!).body, "net:/offline.html");
});

test("pages, data and API answers are never stored", async () => {
  const b = load(online);
  await b.run("install");
  await b.request("/student/applications", { mode: "navigate" });
  assert.equal(await b.request("/api/account/export"), null, "API calls are left to the browser");
  assert.equal(await b.request("/student?_rsc=1"), null, "RSC data is left to the browser");
  const stored = [...b.stores.get("studojob-v2")!.keys()];
  assert.ok(stored.every((u) => /\/offline\.html$|\/icons\//.test(u)), stored.join(","));
});

test("form posts and other sites are not touched", async () => {
  const b = load(online);
  assert.equal(await b.request("/student/searches", { method: "POST", mode: "navigate" }), null);
  assert.equal(await b.request("https://abc.supabase.co/rest/v1/jobs"), null);
  assert.equal(await b.request("https://evil.example/_next/static/x.js"), null, "even when the path looks like our build files");
});

test("build files are cache-first: the second request does not use the network", async () => {
  const b = load(online);
  await b.run("install");
  await (await b.request("/_next/static/chunks/a.js"))!;
  const before = b.fetched.length;
  const again = await (await b.request("/_next/static/chunks/a.js"))!;
  assert.equal(again.body, "net:/_next/static/chunks/a.js");
  assert.equal(b.fetched.length, before);
});

test("failed or opaque answers are not stored", async () => {
  const b = load((u) => (u.includes("bad") ? res("x", false) : u.includes("odd") ? res("x", true, "opaque") : online(u)));
  await b.request("/_next/static/bad.js");
  await b.request("/_next/static/odd.js");
  const stored = [...(b.stores.get("studojob-v2")?.keys() ?? [])];
  assert.equal(stored.some((u) => /bad|odd/.test(u)), false);
});

test("at most 150 build files are kept (oldest dropped first)", async () => {
  const b = load(online);
  for (let i = 0; i < 160; i++) await (await b.request(`/_next/static/f${i}.js`))!;
  const stored = [...b.stores.get("studojob-v2")!.keys()];
  assert.equal(stored.length, 150);
  assert.equal(stored.includes("https://studojob.test/_next/static/f0.js"), false);
  assert.equal(stored.includes("https://studojob.test/_next/static/f159.js"), true);
});

test("manifest: installable name, standalone, icons that exist, a maskable icon", () => {
  const m = manifest();
  assert.equal(m.short_name, "StudoJob");
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url?.startsWith("/"), true);
  for (const i of m.icons ?? []) assert.ok(fs.existsSync(path.join(ROOT, "public", i.src)), i.src);
  assert.ok((m.icons ?? []).some((i) => i.purpose === "maskable"));
  const png = fs.readFileSync(path.join(ROOT, "public", "icons", "icon-512.png"));
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 512);
});

test("the worker registers only in production, in a secure page, where supported", () => {
  assert.equal(shouldRegisterServiceWorker("production", true, true), true);
  assert.equal(shouldRegisterServiceWorker("development", true, true), false);
  assert.equal(shouldRegisterServiceWorker("production", false, true), false);
  assert.equal(shouldRegisterServiceWorker("production", true, false), false);
});

test("config: sw.js is never cached and the proxy skips it", () => {
  const cfg = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
  assert.match(cfg, /source: "\/sw\.js"[\s\S]*no-cache, no-store, must-revalidate/);
  assert.match(cfg, /"worker-src": \["'self'"\]/);
  const proxy = fs.readFileSync(path.join(ROOT, "src", "proxy.ts"), "utf8");
  const re = new RegExp("^" + (proxy.match(/matcher: \["(.+)"\]/)![1].replace(/\\\\/g, "\\")) + "$");
  assert.equal(re.test("/sw.js"), false);
  assert.equal(re.test("/manifest.webmanifest"), false);
  assert.equal(re.test("/student"), true);
  assert.equal(re.test("/swajs"), true, "the dot is a real dot");
});

test("the offline page works with no internet at all: no script, and nothing loaded except the stored icon", () => {
  const html = fs.readFileSync(path.join(ROOT, "public", "offline.html"), "utf8");
  assert.doesNotMatch(html, /<script/i);
  const refs = [...html.matchAll(/(?:src|href)="([^"]*)"/g)].map((m) => m[1]).filter((u) => u !== "");
  assert.deepEqual(refs, ["/icons/icon-192.png"], "only the icon, which the worker stores at install");
  assert.ok(SW.includes('"/icons/icon-192.png"'));
  assert.match(html, /<h1>You are offline<\/h1>/);
});
