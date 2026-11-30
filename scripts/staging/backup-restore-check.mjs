/**
 * Backup-restore drill check (plan s.5 Stage 2). READ-ONLY: compares a database with a copy restored from its backup.
 *   SOURCE_URL=postgres://...  RESTORED_URL=postgres://...  node scripts/staging/backup-restore-check.mjs
 * It checks: same tables, same row counts, row-level security still on for every public table, same policies and functions.
 * It refuses when both addresses point at the same database (a "restore" over the original would prove nothing).
 */
import pg from "pg";

export function sameDatabase(a, b) {
  try {
    const x = new URL(a), y = new URL(b);
    return x.hostname === y.hostname && (x.port || "5432") === (y.port || "5432") && x.pathname === y.pathname;
  } catch {
    return true; // unreadable addresses: refuse
  }
}

/** Compares two snapshots; returns a list of differences (empty = the restore is complete). */
export function compareSnapshots(src, dst) {
  const diffs = [];
  for (const [t, n] of Object.entries(src.counts)) {
    if (!(t in dst.counts)) diffs.push(`missing table ${t}`);
    else if (dst.counts[t] !== n) diffs.push(`${t}: ${n} rows in the source, ${dst.counts[t]} restored`);
  }
  for (const t of src.rls) if (!dst.rls.includes(t)) diffs.push(`row-level security is OFF on ${t} after the restore`);
  for (const p of src.policies) if (!dst.policies.includes(p)) diffs.push(`missing policy ${p}`);
  for (const f of src.functions) if (!dst.functions.includes(f)) diffs.push(`missing function ${f}`);
  return diffs;
}

async function snapshot(url) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("set default_transaction_read_only = on");
    const tables = (await c.query("select schemaname||'.'||tablename t from pg_tables where schemaname in ('public','private','auth','storage') order by 1")).rows.map((r) => r.t);
    const counts = {};
    for (const t of tables) counts[t] = Number((await c.query(`select count(*)::bigint n from ${t.split(".").map((p) => `"${p}"`).join(".")}`)).rows[0].n);
    const rls = (await c.query("select schemaname||'.'||tablename t from pg_tables where schemaname='public' and rowsecurity order by 1")).rows.map((r) => r.t);
    const policies = (await c.query("select schemaname||'.'||tablename||':'||policyname p from pg_policies order by 1")).rows.map((r) => r.p);
    const functions = (await c.query("select n.nspname||'.'||p.proname f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') order by 1")).rows.map((r) => r.f);
    return { counts, rls, policies, functions };
  } finally {
    await c.end();
  }
}

async function main() {
  const { SOURCE_URL, RESTORED_URL } = process.env;
  if (!SOURCE_URL || !RESTORED_URL) { console.error("Set SOURCE_URL and RESTORED_URL."); process.exit(2); }
  if (sameDatabase(SOURCE_URL, RESTORED_URL)) { console.error("SOURCE_URL and RESTORED_URL are the same database. Restore into a separate scratch database."); process.exit(2); }
  const [src, dst] = await Promise.all([snapshot(SOURCE_URL), snapshot(RESTORED_URL)]);
  const diffs = compareSnapshots(src, dst);
  console.log(`${Object.keys(src.counts).length} tables, ${Object.values(src.counts).reduce((a, b) => a + b, 0)} rows, ${src.policies.length} policies, ${src.functions.length} functions checked.`);
  if (diffs.length) { console.error("RESTORE INCOMPLETE:\n- " + diffs.join("\n- ")); process.exit(1); }
  console.log("Restore matches the source.");
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/staging/backup-restore-check.mjs")) main().catch((e) => { console.error(e.message); process.exit(1); });
