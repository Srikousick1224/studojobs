/**
 * Shared helpers for database tests that run on PGlite (Postgres compiled to WebAssembly) with a small imitation of Supabase's
 * auth and storage schemas. LOCAL ONLY: it never touches a real Supabase project, and it is not real Supabase
 * (no PostgREST, no JWT checking, one connection).
 */
import { PGlite } from "@electric-sql/pglite";
import { fuzzystrmatch } from "@electric-sql/pglite/contrib/fuzzystrmatch";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export const SHIM = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb not null default '{}'::jsonb, raw_app_meta_data jsonb not null default '{"provider":"email"}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null, name text not null);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:greatest(cardinality(string_to_array(name, '/')) - 1, 0)] $$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to authenticated, service_role;
grant select on storage.objects to anon;
`;

const list = (dir) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(".sql") && !f.startsWith("ROLLBACK_")).sort();
export const read = (dir, file) => fs.readFileSync(path.join(root, dir, file), "utf8");
export const proposedFile = (re) => {
  const f = list("proposed").find((x) => re.test(x));
  if (!f) throw new Error(`No proposed migration matches ${re}`);
  return f;
};
export const rollbackFile = (re) => {
  const f = fs.readdirSync(path.join(root, "proposed")).find((x) => x.startsWith("ROLLBACK_") && re.test(x.replace("ROLLBACK_", "")));
  if (!f) throw new Error(`No rollback file matches ${re}`);
  return f;
};

/** A fresh database with the shim, migrations 001-007, then the listed proposed migrations (regular expressions on file names, in order).
 *  `options` goes to PGlite, for example { extensions: { fuzzystrmatch } } when a migration needs a contrib extension. */
export async function makeDb(proposed = [], options = {}) {
  const db = new PGlite({ ...options, extensions: { fuzzystrmatch, ...(options.extensions ?? {}) } }); // 017 needs fuzzystrmatch, so every database has it
  await db.exec(SHIM);
  for (const f of list("migrations")) await db.exec(read("migrations", f));
  for (const re of proposed) await db.exec(read("proposed", proposedFile(re)));
  return db;
}

/** Test helpers bound to one database. */
export function runner(db) {
  let passed = 0, failed = 0;
  const check = (name, ok, detail = "") => {
    if (ok) passed++; else failed++;
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? "  -> " + detail : ""}`);
  };
  /** Run as the operator (the migration owner): auth.uid() is null, row-level security does not apply. */
  const op = async (sql, p = []) => (await db.query(sql, p)).rows;
  /** Run one statement as a signed-in user (uid) or as a logged-out visitor (uid null), the way the API would. */
  async function as(uid, sql, p = []) {
    await db.exec("begin");
    try {
      await db.exec(`set local role ${uid ? "authenticated" : "anon"}`);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
      const r = await db.query(sql, p);
      await db.exec("commit");
      return { rows: r.rows };
    } catch (e) {
      await db.exec("rollback");
      return { error: String(e.message ?? e), code: e.code };
    }
  }
  const user = async (role, name = `Test ${role}`) => {
    const id = randomUUID();
    await db.query("insert into auth.users (id,email,raw_user_meta_data) values ($1,$2,$3)", [id, `${id}@t.test`, JSON.stringify({ role, full_name: name })]);
    return id;
  };
  /** Operator-only promotion for test setup (the app never does this). */
  const admin = async (name = "Test admin") => {
    const id = await user("employer", name);
    await db.query("update public.profiles set role='admin' where id=$1", [id]);
    return id;
  };
  /** Run fixture changes that must set exact old timestamps: triggers are skipped, so use only to move time backwards. */
  const aged = async (fn) => {
    await db.exec("set session_replication_role = replica");
    try { return await fn(); } finally { await db.exec("set session_replication_role = origin"); }
  };
  const done = () => {
    console.log(`\n${passed} passed, ${failed} failed`);
    return failed === 0;
  };
  return { check, op, as, user, admin, aged, done, counts: () => ({ passed, failed }) };
}
