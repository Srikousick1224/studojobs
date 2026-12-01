/**
 * Résumé drafts (proposed migration 019) and interview prep notes (proposed migration 020) security test.
 * Local PGlite only, never a real project. Run: npm run test:student-tools-db. QUICK=1 runs only the first suite.
 */
import { randomUUID } from "node:crypto";
import { makeDb, proposedFile, read, rollbackFile, runner } from "./pglite-helpers.mjs";

const BEFORE = [/000009_/, /000010_/, /000011_/, /000012_/, /000013_/, /000014_/, /000015_/, /000016_/, /000017_/, /000018_/];

async function suite(label, before) {
  console.log(`\n=========== ${label} ===========`);
  const db = await makeDb([...before, /000019_/, /000020_/]);
  const t = runner(db);
  const { check, op, as, user, admin } = t;
  const s1 = await user("student", "Asha"), s2 = await user("student", "Ravi"), emp = await user("employer"), adm = await admin();
  const big = JSON.stringify({ summary: "x".repeat(40000) });

  // ---------- 019 résumé drafts ----------
  const put = (uid, data, who = uid) => as(uid, "insert into public.resume_drafts (student_id, data) values ($1, $2)", [who, data]);
  check("019: a student saves a draft", !(await put(s1, '{"name":"Asha"}')).error);
  check("019: only one draft per student", !!(await put(s1, '{"name":"again"}')).error);
  check("019: cannot save a draft for someone else", !!(await put(s1, "{}", s2)).error);
  check("019: an employer cannot save a draft", !!(await put(emp, "{}")).error);
  check("019: a visitor cannot save a draft", !!(await as(null, "insert into public.resume_drafts (student_id, data) values ($1,'{}')", [s1])).error);
  check("019: a draft over 32 KB is refused", !!(await put(s2, big)).error);
  check("019: a draft that is not an object is refused", !!(await put(s2, "[1,2]")).error);
  check("019: another student cannot read it", (await as(s2, "select 1 from public.resume_drafts where student_id=$1", [s1])).rows?.length === 0);
  check("019: an employer cannot read it", (await as(emp, "select 1 from public.resume_drafts")).rows?.length === 0);
  check("019: an admin cannot read it", (await as(adm, "select 1 from public.resume_drafts")).rows?.length === 0);
  check("019: a visitor cannot read the table", !!(await as(null, "select 1 from public.resume_drafts")).error);
  await as(s2, "update public.resume_drafts set data = '{\"name\":\"hacked\"}'");
  await as(s2, "delete from public.resume_drafts");
  await as(s2, "update public.resume_drafts set student_id = $1", [s2]);
  check("019: another student cannot take my draft by making it theirs", (await op("select count(*)::int n from public.resume_drafts where student_id=$1", [s1]))[0].n === 1);
  check("019: another student's blanket update and delete touch nothing", (await op("select data->>'name' n from public.resume_drafts where student_id=$1", [s1]))[0]?.n === "Asha");
  check("019: the owner updates the draft", !(await as(s1, "update public.resume_drafts set data='{\"name\":\"Asha Rao\"}' where student_id=$1", [s1])).error);
  check("019: the owner cannot move the draft to someone else", !!(await as(s1, "update public.resume_drafts set student_id=$2 where student_id=$1", [s1, s2])).error);
  await op("update public.profiles set is_suspended = true where id=$1", [s1]);
  check("019: a suspended student cannot change the draft", (await as(s1, "update public.resume_drafts set data='{\"name\":\"z\"}' where student_id=$1 returning 1", [s1])).error !== undefined
    || (await op("select data->>'name' n from public.resume_drafts where student_id=$1", [s1]))[0].n === "Asha Rao");
  await op("update public.profiles set is_suspended = false where id=$1", [s1]);
  check("019: the owner deletes the draft", !(await as(s1, "delete from public.resume_drafts where student_id=$1", [s1])).error
    && (await op("select count(*)::int n from public.resume_drafts"))[0].n === 0);

  // ---------- 020 interview prep ----------
  const iv = randomUUID();
  const note = (uid, key, data = '{"text":"hi"}', who = uid) => as(uid, "insert into public.interview_prep (student_id, key, data) values ($1,$2,$3)", [who, key, data]);
  check("020: a student saves a practice answer", !(await note(s1, "answer:q1")).error);
  check("020: a student saves checklist ticks for an interview", !(await note(s1, `checklist:${iv}`, '{"ticks":["link"]}')).error);
  check("020: the same key twice is refused", !!(await note(s1, "answer:q1")).error);
  for (const bad of ["answer:", "answer:Q1", "answer:../x", "notes:q1", "checklist:not-a-uuid", "answer:" + "a".repeat(41)]) {
    check(`020: a bad key is refused (${bad.slice(0, 20)})`, !!(await note(s1, bad)).error);
  }
  check("020: cannot save a note for someone else", !!(await note(s1, "answer:q2", '{}', s2)).error);
  check("020: an employer cannot save notes", !!(await note(emp, "answer:q1")).error);
  check("020: a note over 8 KB is refused", !!(await note(s1, "answer:q3", JSON.stringify({ text: "x".repeat(9000) }))).error);
  check("020: another student cannot read the notes", (await as(s2, "select 1 from public.interview_prep where student_id=$1", [s1])).rows?.length === 0);
  check("020: an employer (even the interviewer) cannot read them", (await as(emp, "select 1 from public.interview_prep")).rows?.length === 0);
  check("020: an admin cannot read them", (await as(adm, "select 1 from public.interview_prep")).rows?.length === 0);
  check("020: a visitor cannot read the table", !!(await as(null, "select 1 from public.interview_prep")).error);
  await as(s2, "update public.interview_prep set data='{\"text\":\"hacked\"}'");
  await as(s2, "delete from public.interview_prep");
  await as(s2, "update public.interview_prep set student_id = $1", [s2]);
  check("020: another student cannot take my notes by making them theirs", (await op("select count(*)::int n from public.interview_prep where student_id=$1", [s1]))[0].n === 2);
  check("020: another student's blanket update and delete touch nothing", (await op("select count(*)::int n from public.interview_prep where student_id=$1 and data->>'text'='hi'", [s1]))[0].n === 1);
  check("020: the owner updates an answer", !(await as(s1, "update public.interview_prep set data='{\"text\":\"better\"}' where student_id=$1 and key='answer:q1'", [s1])).error);
  check("020: the key cannot change", !!(await as(s1, "update public.interview_prep set key='answer:q9' where student_id=$1 and key='answer:q1'", [s1])).error);
  check("020: not even the database owner can move a note to someone else", await op("update public.interview_prep set student_id=$2 where student_id=$1", [s1, s2]).then(() => false, () => true));
  await op("insert into public.interview_prep (student_id, key, data) select $1, 'answer:z' || g, '{}' from generate_series(1, 198) g", [s2]);
  check("020: 200 notes are allowed", !(await note(s2, "answer:last1")).error && !(await note(s2, "answer:last2")).error);
  check("020: the 201st is refused", !!(await note(s2, "answer:over")).error);
  await op("delete from auth.users where id=$1", [s2]);
  check("020: notes go with the account", (await op("select count(*)::int n from public.interview_prep where student_id=$1", [s2]))[0].n === 0);

  // ---------- rollbacks ----------
  await db.exec(read("proposed", rollbackFile(/000020_/)));
  check("020 rollback removes its table and keeps 019", (await op("select to_regclass('public.interview_prep') a, to_regclass('public.resume_drafts') b"))[0].a === null);
  await db.exec(read("proposed", rollbackFile(/000019_/)));
  check("019 rollback removes its table, profiles stay", (await op("select to_regclass('public.resume_drafts') a"))[0].a === null && (await op("select count(*)::int n from public.profiles"))[0].n >= 3);
  await db.exec(read("proposed", proposedFile(/000019_/)));
  await db.exec(read("proposed", proposedFile(/000020_/)));
  check("019 and 020 apply again after the rollbacks", (await op("select to_regclass('public.interview_prep') a, to_regclass('public.resume_drafts') b"))[0].b !== null);
  return t.done();
}

const ok1 = await suite("019 + 020 alone", []);
const ok2 = process.env.QUICK ? true : await suite("019 + 020 after 009-018", BEFORE);
process.exit(ok1 && ok2 ? 0 : 1);
