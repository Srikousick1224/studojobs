// LOCAL DEV/TEST ONLY: the Windows version of scripts/dev/ci-e2e.sh (phases A, B, C; Lighthouse skipped: it downloads a tool).
// Never touches a real Supabase project. Needs: PostgreSQL running on 127.0.0.1:54329 with trust auth (a throw-away cluster:
//   initdb -D <folder> -U postgres --auth=trust; pg_ctl -D <folder> -o "-p 54329 -c listen_addresses=127.0.0.1" -w start),
// Microsoft Edge (PW_CHANNEL=msedge, no Playwright browser download), and a normal `npm run build` done once with the local env.
//   node scripts/dev/ci-e2e-windows.mjs
// The test servers are started attached to this script (a detached child gets its own console on Windows, and closing it
// shuts the child down). The fake Claude means the AI journey needs no account and costs nothing.
import { execSync, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PG = process.env.PG_BIN ?? "C:\\Program Files\\PostgreSQL\\18\\bin";
const ENV = {
  ...process.env,
  DATABASE_ADMIN_URL: "postgres://postgres@127.0.0.1:54329/postgres",
  DATABASE_URL: "postgres://postgres@127.0.0.1:54329/studojob_local",
  NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54331",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_localstandin0000000000",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3060",
  NEXT_PUBLIC_APP_ENV: "local",
  ANTHROPIC_BASE_URL: "http://127.0.0.1:54340",
  ANTHROPIC_API_KEY: "fake", // any non-empty value: the fake Claude ignores it
  PW_CHANNEL: "msedge",
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const killPort = (port) => { try { execSync(`powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }"`, { stdio: "ignore" }); } catch {} };
// Attached to this driver (a detached child gets its own console, and closing it shuts the child down on Windows).
const bg = (cmd, args, env = ENV) => spawn(cmd, args, { cwd: APP, env, stdio: "ignore", windowsHide: true });
async function waitUrl(url, tries = 60) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.status < 500) return true; } catch {} await sleep(1000); } throw new Error(`not up: ${url}`); }

function startPg() { execSync(`"${PG}\\pg_isready.exe" -h 127.0.0.1 -p 54329`, { stdio: "inherit" }); } // started separately (pg_ctl -w start)
const freshDb = (...a) => execSync(`node scripts/dev/local-db.mjs --proposed --seed ${a.join(" ")}`, { cwd: APP, env: ENV, stdio: "ignore" });
async function startStandin() { killPort(54331); await sleep(800); bg("node", ["scripts/dev/local-supabase.mjs"]); await waitUrl("http://localhost:54331/__health"); }
async function startFake() { killPort(54340); bg("node", ["scripts/dev/fake-claude.mjs"]); await waitUrl("http://127.0.0.1:54340/__last"); }
async function restartApp(env = ENV) { killPort(3060); await sleep(1000); bg("node", ["node_modules/next/dist/bin/next", "start", "-p", "3060"], env); await waitUrl("http://localhost:3060/"); }

const summary = []; let failed = 0;
async function journey(name, extra = {}, env = ENV) {
  const t0 = Date.now();
  let out = "", rc = 0;
  try { out = execSync(`node scripts/dev/e2e/${name}.mjs`, { cwd: APP, env: { ...env, ...extra }, encoding: "utf8", maxBuffer: 64e6, timeout: 15 * 60e3 }); }
  catch (e) { rc = e.status ?? 1; out = String(e.stdout ?? "") + String(e.stderr ?? ""); }
  const tally = (out.match(/(\d+) passed, (\d+) failed/g) ?? []).at(-1) ?? "no tally";
  const fails = out.split("\n").filter((l) => /^\s+FAIL\s/.test(l)).slice(0, 4).map((l) => l.trim().slice(0, 160));
  summary.push(`${name.padEnd(15)} ${rc === 0 ? "PASS" : "FAIL"} ${tally} (${Math.round((Date.now() - t0) / 1000)}s)${fails.length ? "\n    " + fails.join("\n    ") : ""}`);
  console.log(summary.at(-1));
  if (rc !== 0) failed = 1;
  await restartApp(env);
}

startPg();
// Phase A
freshDb(); await startStandin(); await startFake(); await restartApp();
for (const n of ["e8", "signup", "keyboard", "member", "settings", "community", "admin-review", "metrics", "deletion", "audit", "ops", "a11y", "layout-shift", "marketplace", "open-redirect", "export-paging", "search", "stage4"]) await journey(n);
await journey("pwa", { PWA_STOP_SERVER: "1" });
summary.push("lighthouse      SKIPPED (would download @lhci/cli: needs Harish's OK)");
// Phase B
freshDb("--with-009"); await startStandin(); await restartApp();
await journey("moderation009");
await journey("admin-review");
// Phase C
killPort(3060);
const PROD = { ...ENV, NEXT_PUBLIC_APP_ENV: "production" };
try {
  execSync("node node_modules/next/dist/bin/next build", { cwd: APP, env: PROD, stdio: "ignore", timeout: 15 * 60e3 });
  await restartApp(PROD);
  await journey("production-mode", {}, PROD);
} catch (e) { summary.push(`production-mode FAIL (build: ${String(e.message).slice(0, 120)})`); failed = 1; }
// Rebuild the normal local build so the folder is left as it was
killPort(3060);
try { execSync("node node_modules/next/dist/bin/next build", { cwd: APP, env: ENV, stdio: "ignore", timeout: 15 * 60e3 }); } catch {}
for (const p of [3060, 54331, 54340]) killPort(p);
console.log("\n================ summary ================\n" + summary.join("\n") + `\nRESULT ${failed ? "FAIL" : "PASS"}`);
process.exit(failed);
