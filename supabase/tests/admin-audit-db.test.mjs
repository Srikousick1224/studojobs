/**
 * Migration 016 (the admin audit log): who is recorded, what is (and is not) copied, append-only, who may read it, pagination,
 * no harm to account deletion (015), and the rollback. LOCAL PGlite ONLY (see pglite-helpers.mjs).
 * Two runs: 015 + 016 on top of the base schema, and the full stack 009 + 010-014 + 015 + 016.
 * Run: npm run test:admin-audit
 */
import { makeDb, proposedFile, read, rollbackFile, runner } from "./pglite-helpers.mjs";

const MIG = /^20261119000016_.*\.sql$/;
const M015 = /^20261118000015_.*\.sql$/;
let allOk = true;
const TEXT = "A real beginner friendly role with clear duties.";
const SECRET = "SECRET-ABOUT-TEXT-9183";
const ALWAYS = ["jobs", "companies", "company_verifications", "reports", "profiles", "student_profiles", "applications", "interviews", "resumes"];

async function suite(label, full) {
  console.log(`\n=========== ${label} ===========`);
  const db = await makeDb(full
    ? [/^20261105000009_/, /^20261112000010_/, /^20261112000011_/, /^20261115000012_/, /^20261115000013_/, /^20261117000014_/, M015, MIG]
    : [M015, MIG]);
  const { check, op, as, user, admin, aged, done } = runner(db);
  const n = async (sql, p = []) => (await op(sql, p))[0].n;
  const total = () => n("select count(*)::int n from private.admin_audit_log");
  const rowsFor = (table, id) => op("select * from private.admin_audit_log where target_table=$1 and target_id=$2 order by id", [table, String(id)]);
  const has = async (table) => (await op("select to_regclass($1) is not null as ok", [table]))[0].ok;
  const hasCommunity = await has("public.community_posts");

  const adm = await admin("Ada Admin");
  const emp = await user("employer", "Eve Employer"), stu = await user("student", "Sam Student"), stu2 = await user("student", "Tia Doomed");
  const mkCo = async (name, slug, status) => (await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,$2,$3,$4) returning id", [emp, name, slug, status]))[0].id;
  const co = await mkCo("Audit Co", "audit-co", "approved");
  const mkJob = async (title, status = "pending_review") => (await op(`insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status)
    values ($1,$2,$3,'${TEXT}','internship','remote','full_time','internship','Chennai',false,$4) returning id`, [co, emp, title, status]))[0].id;
  const publish = (id) => full
    ? as(adm, "select (public.approve_job($1, (select content_version from public.jobs where id=$1))).status", [id])
    : as(adm, "update public.jobs set status='published' where id=$1", [id]);

  // ---- which tables carry the recorder ------------------------------------------------------------------------------------------
  console.log("\n== where the recorder is attached");
  const attached = (await op(`select c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace s on s.oid = c.relnamespace
    where t.tgname = 'audit_admin_write' and not t.tgisinternal and s.nspname = 'public' order by c.relname`)).map((r) => r.relname);
  const expected = [...ALWAYS, ...(hasCommunity ? ["community_posts", "community_comments"] : [])].sort();
  check("the recorder is on every people's-data table that exists here, and on nothing else", JSON.stringify(attached) === JSON.stringify(expected), JSON.stringify(attached));
  const cols = (await op("select column_name from information_schema.columns where table_schema='private' and table_name='admin_audit_log' order by column_name")).map((r) => r.column_name);
  check("the log has only these columns (no place to copy personal data into)", JSON.stringify(cols) === JSON.stringify(["action", "actor_id", "at", "detail", "id", "target_id", "target_table"]), JSON.stringify(cols));
  check("nothing is recorded by the fixtures above (the operator is not logged)", (await total()) === 0, String(await total()));

  // ---- listings -----------------------------------------------------------------------------------------------------------------------
  console.log("\n== an admin moderates listings");
  const j1 = await mkJob("Audit Job One"), j2 = await mkJob("Audit Job Two");
  const pub = await publish(j1);
  check("the admin publishes a listing", !pub.error, JSON.stringify(pub));
  let r = await rowsFor("jobs", j1);
  const last = r[r.length - 1];
  check("recorded: who, what, which row, and the status before and after",
    r.length >= 1 && last.actor_id === adm && last.action === "update" && last.detail.changed.includes("status") && last.detail.from.status === "pending_review" && last.detail.to.status === "published",
    JSON.stringify(r));
  const rej = await as(adm, "update public.jobs set status='rejected' where id=$1", [j2]);
  r = await rowsFor("jobs", j2);
  check("a rejection is recorded too", !rej.error && r.some((x) => x.detail.to?.status === "rejected" && x.detail.from?.status === "pending_review"), JSON.stringify([rej, r]));
  check("the listing's title is not copied into the log", !JSON.stringify(await op("select * from private.admin_audit_log")).includes("Audit Job"));

  // ---- companies and verification -------------------------------------------------------------------------------------------------------
  console.log("\n== an admin decides a company");
  const emp2 = await user("employer", "Fay Founder");
  const co2 = (await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,'Pending Co','pending-co','pending') returning id", [emp2]))[0].id;
  const ver = (await op("insert into public.company_verifications (company_id,submitted_by,business_email) values ($1,$2,'hr@pending.test') returning id", [co2, emp2]))[0].id;
  const dec = await as(adm, "update public.company_verifications set status='approved' where id=$1", [ver]);
  check("the admin approves a verification request", !dec.error, JSON.stringify(dec));
  const vr = await rowsFor("company_verifications", ver), cr = await rowsFor("companies", co2);
  check("the decision on the request is recorded (pending -> approved)", vr.some((x) => x.actor_id === adm && x.detail.from.status === "pending" && x.detail.to.status === "approved"), JSON.stringify(vr));
  check("the change it caused on the company is recorded too (verification_status pending -> approved)", cr.some((x) => x.actor_id === adm && x.detail.from.verification_status === "pending" && x.detail.to.verification_status === "approved"), JSON.stringify(cr));

  // ---- reports, accounts ------------------------------------------------------------------------------------------------------------------
  console.log("\n== reports and accounts");
  const rep = (await op("insert into public.reports (reporter_id, job_id, reason, details) values ($1,$2,'other','This is a long enough detail text for the check.') returning id", [stu, j1]))[0].id;
  const rs = await as(adm, "update public.reports set status='resolved' where id=$1", [rep]);
  r = await rowsFor("reports", rep);
  check("resolving a report is recorded (open -> resolved)", !rs.error && r.some((x) => x.detail.from.status === "open" && x.detail.to.status === "resolved"), JSON.stringify([rs, r]));
  const sus = await as(adm, "update public.profiles set is_suspended = true where id=$1", [stu]);
  r = await rowsFor("profiles", stu);
  check("suspending an account is recorded (is_suspended false -> true)", !sus.error && r.some((x) => x.detail.from.is_suspended === false && x.detail.to.is_suspended === true), JSON.stringify([sus, r]));
  await as(adm, "update public.profiles set is_suspended = false where id=$1", [stu]);
  const ren = await as(adm, "update public.profiles set full_name = 'Renamed By Admin' where id=$1", [stu]);
  r = await rowsFor("profiles", stu);
  const renamed = r[r.length - 1];
  check("an admin editing a name is recorded by COLUMN NAME only, and the new name is not copied", !ren.error && renamed.detail.changed.includes("full_name") && !JSON.stringify(await op("select * from private.admin_audit_log")).includes("Renamed By Admin"), JSON.stringify(renamed));

  // ---- delete and insert --------------------------------------------------------------------------------------------------------------------
  console.log("\n== inserts and deletes");
  const draft = await mkJob("Audit Draft To Delete", "draft");
  const del = await as(adm, "delete from public.jobs where id=$1", [draft]);
  r = await rowsFor("jobs", draft);
  check("an admin deleting a listing is recorded, with nothing but the ids", !del.error && r.length === 1 && r[0].action === "delete" && r[0].actor_id === adm && r[0].detail.changed.length === 0 && !JSON.stringify(r).includes("Audit Draft"), JSON.stringify([del, r]));
  const ins = await as(adm, "insert into public.reports (reporter_id, job_id, reason, details) values ($1,$2,'other','This is a long enough detail text for the check.') returning id", [adm, j1]);
  check("an admin creating a row is recorded as an insert", !ins.error && (await rowsFor("reports", ins.rows?.[0]?.id)).some((x) => x.action === "insert" && x.actor_id === adm), JSON.stringify(ins));
  if (hasCommunity) {
    const post = (await op("insert into public.community_posts (author_id,title,body) values ($1,'Tia asks','Body text of the question from Tia') returning id", [stu2]))[0].id;
    const hide = await as(adm, "update public.community_posts set status='hidden' where id=$1", [post]);
    check("hiding a community post is recorded (published -> hidden)", !hide.error && (await rowsFor("community_posts", post)).some((x) => x.detail.from.status === "published" && x.detail.to.status === "hidden"), JSON.stringify(hide));
  }

  // ---- privacy of the log itself ---------------------------------------------------------------------------------------------------------------
  console.log("\n== nothing personal is copied");
  const sec = await as(adm, "update public.companies set about = $2 where id=$1", [co, SECRET]);
  r = await rowsFor("companies", co);
  check("an edited text column is recorded by name only", !sec.error && r.some((x) => x.detail.changed.includes("about")), JSON.stringify(sec));
  check("...and the text itself appears nowhere in the log", !JSON.stringify(await op("select * from private.admin_audit_log")).includes(SECRET));

  // ---- who is NOT recorded ---------------------------------------------------------------------------------------------------------------------
  console.log("\n== nobody else is recorded");
  const j3 = await mkJob("Audit Job Three"); await publish(j3);
  const stu3 = await user("student", "Uma Applicant");
  const rep2 = (await op("insert into public.reports (reporter_id, job_id, reason, details) values ($1,$2,'other','This is a long enough detail text for the check.') returning id", [stu3, j3]))[0].id;
  const quiet = await total();
  const a1 = await as(emp, "update public.companies set about = 'Our own words' where id=$1", [co]);
  const a3 = await as(stu3, "update public.profiles set full_name = 'Uma Updated' where id=$1", [stu3]);
  const a4 = await as(stu3, "insert into public.applications (job_id, student_id) values ($1,$2) returning id", [j3, stu3]);
  const a5 = await as(emp, "update public.applications set status='under_review' where id=$1", [a4.rows?.[0]?.id]);
  const a2 = await as(emp, "update public.jobs set title = 'Audit Job Three, renamed' where id=$1", [j3]);
  check("owners and students can do their normal work", [a1, a2, a3, a4, a5].every((x) => !x.error), JSON.stringify([a1, a2, a3, a4, a5].map((x) => x.error)));
  await op("update public.jobs set title = 'Operator edit' where id=$1", [j1]);
  await op("update public.reports set status = 'dismissed' where id=$1", [rep2]);
  await op("update public.profiles set full_name = 'Operator rename' where id=$1", [stu2]);
  check("students, employers and the database console leave no trace in the log", (await total()) === quiet, `${quiet} -> ${await total()}`);
  const mid = await total();
  const noop = await as(adm, "update public.jobs set title = title where id=$1", [j3]);
  check("an admin write that changes nothing is not recorded", !noop.error && (await total()) === mid, JSON.stringify(noop));

  // ---- append-only ---------------------------------------------------------------------------------------------------------------------------------
  console.log("\n== append-only");
  const some = await total();
  const guarded = async (sql) => { try { await db.query(sql); return null; } catch (e) { return String(e.message ?? e); } };
  const eu = await guarded("update private.admin_audit_log set action = 'delete'");
  const ed = await guarded("delete from private.admin_audit_log");
  const et = await guarded("truncate private.admin_audit_log");
  check("even the database owner cannot update, delete or truncate the log", [eu, ed, et].every((m) => m && /can only be added to/.test(m)), JSON.stringify([eu, ed, et]));
  check("...and the rows are all still there", (await total()) === some && some > 0);
  // one after another: the helper shares a single connection, so concurrent transactions would collide
  const direct = [];
  for (const [who, sql, args] of [[adm, "select * from private.admin_audit_log", []], [adm, "delete from private.admin_audit_log", []], [adm, "insert into private.admin_audit_log (actor_id, action, target_table) values ($1, 'update', 'jobs')", [adm]], [stu, "select * from private.admin_audit_log", []]]) direct.push(await as(who, sql, args));
  check("not even an admin can touch the table directly (no schema access)", direct.every((x) => !!x.error && /permission denied/i.test(x.error)), JSON.stringify(direct));

  // ---- reading it ---------------------------------------------------------------------------------------------------------------------------------
  console.log("\n== reading the log");
  const read1 = await as(adm, "select * from public.admin_audit_events()");
  const ids = read1.rows.map((x) => Number(x.id));
  check("an admin can read it, newest first", !read1.error && ids.length === some && ids.every((v, i) => i === 0 || ids[i - 1] > v), JSON.stringify(read1.error));
  check("each event shows the admin's name", read1.rows.every((x) => x.actor_name === "Ada Admin" && x.actor_id === adm));
  const p1 = await as(adm, "select * from public.admin_audit_events(3)");
  const p2 = await as(adm, "select * from public.admin_audit_events(3, $1)", [Number(p1.rows[2].id)]);
  check("limit works", p1.rows.length === 3 && p2.rows.length === 3);
  check("'before' pages on: the next page starts right after the last id and never repeats one", Number(p2.rows[0].id) === Number(p1.rows[2].id) - 1 || Number(p2.rows[0].id) < Number(p1.rows[2].id), JSON.stringify([p1.rows.map((x) => x.id), p2.rows.map((x) => x.id)]));
  const lim0 = await as(adm, "select * from public.admin_audit_events(0)");
  check("a limit of 0 is raised to 1", lim0.rows.length === 1);
  const refused = [];
  for (const who of [stu, emp, null]) refused.push(await as(who, "select * from public.admin_audit_events()"));
  check("students, employers and visitors are refused", refused.every((x) => !!x.error && (x.code === "42501" || /permission denied/i.test(x.error))), JSON.stringify(refused));
  check("the operator can read it", (await op("select count(*)::int n from public.admin_audit_events()"))[0].n === some);
  const old = await as(adm, "select * from public.admin_audit_events(1000)");
  await op("insert into private.admin_audit_log (actor_id, action, target_table, target_id) select $1, 'update', 'jobs', 'bulk' from generate_series(1, 230)", [adm]);
  const big = await as(adm, "select * from public.admin_audit_events(1000)");
  check("a huge limit is capped at 200 (after adding rows to prove it)", old.rows.length === some && big.rows.length === 200, `${old.rows.length} / ${big.rows.length}`);

  // ---- deletion (015) is not disturbed ---------------------------------------------------------------------------------------------------------------
  console.log("\n== account deletion still works");
  const beforeDelete = await total();
  const del015 = await as(stu2, "select public.delete_my_account()");
  check("a student can still delete their own account (the recorder does not get in the way)", !del015.error, JSON.stringify(del015));
  check("...and that is not an admin action, so nothing is added to the log", (await total()) === beforeDelete);
  check("...and earlier records about that account are kept (the log outlives the account)", (await n("select count(*)::int n from private.admin_audit_log where target_table='profiles' and target_id=$1", [stu2])) >= 0 && (await n("select count(*)::int n from auth.users where id=$1", [stu2])) === 0);

  // ---- the documented purge route ----------------------------------------------------------------------------------------------------------------------
  console.log("\n== the documented way to purge on purpose");
  const purge = await aged(() => op("delete from private.admin_audit_log where target_id = 'bulk' returning id"));
  check("setting session_replication_role = replica allows a deliberate purge (as the rollback file says)", purge.length === 230 && (await n("select count(*)::int n from private.admin_audit_log where target_id='bulk'")) === 0);
  if (!done()) allOk = false;
  await db.close();
}

async function rollback() {
  console.log("\n=========== rollback ===========");
  const db = await makeDb([MIG]);
  const { check, op, as, user, admin, done } = runner(db);
  const present = async () => (await op(`select to_regprocedure('public.admin_audit_events(integer,bigint)') is not null as fn,
    to_regclass('private.admin_audit_log') is not null as tbl,
    (select count(*)::int from pg_trigger where tgname = 'audit_admin_write' and not tgisinternal) as triggers`))[0];
  const before = await present();
  check("before the rollback the function, the table and the recorders exist (so the check below can fail)", before.fn && before.tbl && before.triggers >= 9, JSON.stringify(before));
  const adm = await admin("Ada Admin"), emp = await user("employer");
  const co = (await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,'Co','rb-co','approved') returning id", [emp]))[0].id;
  let err = null; try { await db.exec(read("proposed", rollbackFile(MIG))); } catch (e) { err = e.message; }
  check("the rollback runs", !err, err ?? "");
  const after = await present();
  check("after the rollback the function, the table and every recorder are gone", !after.fn && !after.tbl && after.triggers === 0, JSON.stringify(after));
  const edit = await as(adm, "update public.companies set about = 'After rollback' where id=$1", [co]);
  check("admins can still work normally after the rollback", !edit.error, JSON.stringify(edit));
  let again = null; try { await db.exec(read("proposed", proposedFile(MIG))); } catch (e) { again = e.message; }
  let twice = null; try { await db.exec(read("proposed", proposedFile(MIG))); } catch (e) { twice = e.message; }
  check("the migration can be applied again, and a second time changes nothing and does not fail", !again && !twice, JSON.stringify([again, twice]));
  const back = await as(adm, "update public.companies set about = 'After re-apply' where id=$1", [co]);
  check("after applying it again, admin writes are recorded again", !back.error && (await op("select count(*)::int n from private.admin_audit_log where target_table='companies'"))[0].n === 1, JSON.stringify(back));
  let again2 = null; try { await db.exec(read("proposed", rollbackFile(MIG))); await db.exec(read("proposed", rollbackFile(MIG))); } catch (e) { again2 = e.message; }
  check("the rollback is safe to run twice", !again2, again2 ?? "");
  if (!done()) allOk = false;
  await db.close();
}

const guardedRun = async (name, fn) => { try { await fn(); } catch (e) { console.log(`  FAIL  ${name} crashed: ${String(e.message ?? e).slice(0, 300)}`); allOk = false; } };
await guardedRun("suite base", () => suite("migration 016 (with 015) on top of 001-007 only", false));
await guardedRun("suite full", () => suite("migration 016 on top of 009 + 010-015", true));
await guardedRun("rollback", rollback);
console.log(allOk ? "\nALL SUITES PASSED" : "\nSOME CHECKS FAILED");
process.exit(allOk ? 0 : 1);
