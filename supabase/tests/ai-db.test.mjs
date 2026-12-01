/**
 * AI explanations (proposed migration 027): consent and the AI log. Local PGlite only, never a real project.
 * Run: npm run test:ai-db. Two suites: 027 alone, and after 009-026. QUICK=1 runs only the first.
 */
import { makeDb, proposedFile, read, rollbackFile, runner } from "./pglite-helpers.mjs";

const ALL = [/000009_/, /000010_/, /000011_/, /000012_/, /000013_/, /000014_/, /000015_/, /000016_/, /000017_/, /000018_/, /000019_/, /000020_/, /000021_/, /000022_/, /000023_/, /000024_/, /000025_/, /000026_/];
const INPUT = JSON.stringify({ job: { title: "Web Intern", skills: ["React"] }, student: { skills: ["React"], city: "Bengaluru" } });

async function suite(label, before) {
  console.log(`\n=========== ${label} ===========`);
  const db = await makeDb([...before, /000027_/]);
  const t = runner(db);
  const { check, op, as, user, admin } = t;
  const s1 = await user("student", "Asha"), s2 = await user("student", "Ravi"), emp = await user("employer"), adm = await admin();
  const log = (uid, out = "Good fit.", outcome = "ok", input = INPUT) => as(uid, "select public.log_ai_use(null, 'claude-opus-5-5', $1, $2, $3) id", [input, out, outcome]);

  check("027: no AI log without consent", !!(await log(s1)).error);
  check("027: a student gives consent", !(await as(s1, "insert into public.ai_consents (student_id) values ($1)", [s1])).error);
  check("027: nobody can consent for someone else", !!(await as(s1, "insert into public.ai_consents (student_id) values ($1)", [s2])).error);
  check("027: an employer cannot consent", !!(await as(emp, "insert into public.ai_consents (student_id) values ($1)", [emp])).error);
  check("027: with consent, a use is logged", !!(await log(s1)).rows?.[0]?.id);
  check("027: an employer cannot log AI use", !!(await log(emp)).error);
  check("027: a visitor cannot log AI use", !!(await log(null)).error);
  check("027: a bad outcome is refused", !!(await log(s1, "x", "maybe")).error);
  check("027: input must be an object", !!(await log(s1, "x", "ok", "[1]")).error);
  check("027: a huge input is refused", !!(await log(s1, "x", "ok", JSON.stringify({ t: "x".repeat(5000) }))).error);
  check("027: a long output is cut to 2000 characters", !(await log(s1, "y".repeat(3000))).error && (await op("select max(char_length(output))::int n from private.ai_logs"))[0].n === 2000);
  const mine = await as(s1, "select * from public.my_ai_uses()");
  check("027: the student sees their own log (what the AI saw and said)", mine.rows?.length === 2 && mine.rows[0].input.student.city === "Bengaluru");
  check("027: another student sees nothing of it", (await as(s2, "select * from public.my_ai_uses()")).rows?.length === 0);
  check("027: nobody reads the log table directly", !!(await as(s1, "select * from private.ai_logs")).error && !!(await as(adm, "select * from private.ai_logs")).error);
  check("027: an admin can audit through the function", (await as(adm, "select * from public.admin_ai_uses(10)")).rows?.length === 2);
  check("027: a student cannot use the admin audit", !!(await as(s1, "select * from public.admin_ai_uses(10)")).error);
  check("027: others cannot read my consent", (await as(s2, "select * from public.ai_consents where student_id=$1", [s1])).rows?.length === 0);
  await as(s2, "delete from public.ai_consents");
  check("027: another student's blanket delete does not remove my consent", (await op("select count(*)::int n from public.ai_consents where student_id=$1", [s1]))[0].n === 1);
  await op("update public.profiles set is_suspended = true where id=$1", [s1]);
  check("027: a suspended student cannot use AI", !!(await log(s1)).error);
  await op("update public.profiles set is_suspended = false where id=$1", [s1]);
  for (let i = 0; i < 18; i++) await log(s1);
  check("027: 20 uses a day are allowed", (await op("select count(*)::int n from private.ai_logs where student_id=$1", [s1]))[0].n === 20);
  check("027: the 21st is refused", !!(await log(s1)).error);
  await op("update private.ai_logs set created_at = created_at - interval '2 days' where student_id=$1", [s1]);
  check("027: the next day it works again", !(await log(s1)).error);
  check("027: the student can take consent back", !(await as(s1, "delete from public.ai_consents where student_id=$1", [s1])).error && !!(await log(s1)).error);
  check("027: there is no way to edit a consent (only give or remove)", (await as(s1, "update public.ai_consents set given_at = now() - interval '1 year' returning 1")).rows?.length === 0);
  await op("delete from auth.users where id=$1", [s1]);
  check("027: the log goes with the account", (await op("select count(*)::int n from private.ai_logs where student_id=$1", [s1]))[0].n === 0);

  await db.exec(read("proposed", rollbackFile(/000027_/)));
  check("027 rollback removes everything", (await op("select to_regclass('public.ai_consents') a, to_regclass('private.ai_logs') b, to_regprocedure('public.log_ai_use(uuid,text,jsonb,text,text)') c"))
    .every((r) => r.a === null && r.b === null && r.c === null));
  await db.exec(read("proposed", proposedFile(/000027_/)));
  check("027 applies again after the rollback", (await op("select to_regclass('public.ai_consents') a"))[0].a !== null);
  return t.done();
}

const ok1 = await suite("027 alone", []);
const ok2 = process.env.QUICK ? true : await suite("027 after 009-026", ALL);
process.exit(ok1 && ok2 ? 0 : 1);
