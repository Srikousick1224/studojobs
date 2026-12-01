/**
 * Saved searches (proposed migration 018) security test. Local PGlite only, never a real project.
 * Run: npm run test:saved-searches-db. Runs twice: 018 alone, and 018 after 009-017.
 */
import { makeDb, proposedFile, read, rollbackFile, runner } from "./pglite-helpers.mjs";

const ALL_BEFORE = [/000009_/, /000010_/, /000011_/, /000012_/, /000013_/, /000014_/, /000015_/, /000016_/, /000017_/];

async function suite(label, before) {
  console.log(`\n=========== ${label} ===========`);
  const db = await makeDb([...before, /000018_/]);
  const t = runner(db);
  const { check, op, as, user, admin } = t;
  const s1 = await user("student", "Asha"), s2 = await user("student", "Ravi"), emp = await user("employer"), adm = await admin();
  const add = (uid, name, filters) => as(uid, "insert into public.saved_searches (student_id, name, filters) values ($1,$2,$3) returning id", [uid, name, JSON.stringify(filters)]);

  const a = await add(s1, "React in Bengaluru", { q: "react", location: "Bengaluru" });
  check("a student saves a search", !a.error && a.rows.length === 1, a.error);
  check("the same filters twice are refused", !!(await add(s1, "again", { q: "react", location: "Bengaluru" })).error);
  check("another student may save the same filters", !(await add(s2, "mine", { q: "react", location: "Bengaluru" })).error);
  check("a student cannot save a search for someone else", !!(await as(s1, "insert into public.saved_searches (student_id,name,filters) values ($1,'x','{}')", [s2])).error);
  check("an employer cannot save searches", !!(await add(emp, "x", { q: "x" })).error);
  check("a visitor cannot save searches", !!(await as(null, "insert into public.saved_searches (student_id,name,filters) values ($1,'x','{}')", [s1])).error);
  check("an empty name is refused", !!(await add(s1, "   ", { q: "y" })).error);
  check("a filters value that is not an object is refused", !!(await as(s1, "insert into public.saved_searches (student_id,name,filters) values ($1,'x','[1]')", [s1])).error);

  await op("update public.profiles set is_suspended = true where id = $1", [s2]);
  check("a suspended student cannot add more", !!(await add(s2, "z", { q: "z" })).error);
  await op("update public.profiles set is_suspended = false where id = $1", [s2]);

  check("the owner reads own rows", (await as(s1, "select id from public.saved_searches")).rows?.length === 1);
  check("another student sees none of them", (await as(s2, "select id from public.saved_searches where student_id = $1", [s1])).rows?.length === 0);
  check("an employer sees none", (await as(emp, "select id from public.saved_searches")).rows?.length === 0);
  check("an admin sees none (private to the student)", (await as(adm, "select id from public.saved_searches")).rows?.length === 0);
  check("a visitor cannot read the table", !!(await as(null, "select id from public.saved_searches")).error);

  // UPDATE/DELETE without WHERE and without RETURNING skip the select-policy check, so test them like that.
  await as(s2, "update public.saved_searches set name = 'hacked'");
  await as(s2, "delete from public.saved_searches");
  const mine = await op("select name from public.saved_searches where student_id = $1", [s1]);
  check("another student's blanket update and delete touch nothing of mine", mine.length === 1 && mine[0].name === "React in Bengaluru");
  check("the owner can rename and switch alerts off", !(await as(s1, "update public.saved_searches set name='BLR React', alerts=false where id=$1", [a.rows[0].id])).error);
  check("the owner cannot hand a row to someone else", !!(await as(s1, "update public.saved_searches set student_id=$2 where id=$1", [a.rows[0].id, s2])).error);
  check("not even the database owner can change the owner", await op("update public.saved_searches set student_id=$2 where id=$1", [a.rows[0].id, s2]).then(() => false, () => true));

  for (let i = 0; i < 9; i++) await add(s1, `s${i}`, { q: `q${i}` });
  check("10 saved searches are allowed", (await op("select count(*)::int n from public.saved_searches where student_id=$1", [s1]))[0].n === 10);
  check("the 11th is refused", !!(await add(s1, "eleven", { q: "eleven" })).error);

  check("the owner can delete own row", !(await as(s1, "delete from public.saved_searches where id=$1", [a.rows[0].id])).error
    && (await op("select count(*)::int n from public.saved_searches where id=$1", [a.rows[0].id]))[0].n === 0);
  await op("delete from auth.users where id=$1", [s2]);
  check("rows go with the account", (await op("select count(*)::int n from public.saved_searches where student_id=$1", [s2]))[0].n === 0);

  await db.exec(read("proposed", rollbackFile(/000018_/)));
  check("rollback removes the table", (await op("select to_regclass('public.saved_searches') r"))[0].r === null);
  check("rollback keeps profiles", (await op("select count(*)::int n from public.profiles"))[0].n >= 3);
  await db.exec(read("proposed", proposedFile(/000018_/)));
  check("018 applies again after the rollback", (await op("select to_regclass('public.saved_searches') r"))[0].r !== null);
  return t.done();
}

const ok1 = await suite("018 alone", []);
const ok2 = process.env.QUICK ? true : await suite("018 after 009-017", ALL_BEFORE);
process.exit(ok1 && ok2 ? 0 : 1);
