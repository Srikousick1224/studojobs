/**
 * Migration 017 (better job search): ranking, company and skill matches, typo tolerance, filters, paging, safety, and the rollback.
 * LOCAL PGlite ONLY (see pglite-helpers.mjs). It needs the fuzzystrmatch extension, which PGlite ships as an add-on.
 * Two runs: 017 on top of the base schema, and 017 after all other proposed migrations (009-016).
 * What it does NOT prove: speed on thousands of listings, PostgREST/JWT behaviour, the real Supabase server.
 * Run: npm run test:search-db
 */
import { fuzzystrmatch } from "@electric-sql/pglite/contrib/fuzzystrmatch";
import { makeDb, proposedFile, read, rollbackFile, runner } from "./pglite-helpers.mjs";

const MIG = /^20261124000017_.*\.sql$/;
const EARLIER = [/^20261105000009_/, /^20261112000010_/, /^20261112000011_/, /^20261115000012_/, /^20261115000013_/, /^20261117000014_/, /^20261118000015_/, /^20261119000016_/];
const SIG = "public.search_jobs(text, text, text, text, boolean, text, integer, integer, integer)";
let allOk = true;

async function suite(label, full) {
  console.log(`\n=========== ${label} ===========`);
  const db = await makeDb(full ? [...EARLIER, MIG] : [MIG], { extensions: { fuzzystrmatch } });
  const { check, op, as, user, aged, done } = runner(db);

  // ---- fixtures: two verified companies and six listings (one draft, one past its deadline) ---------------------------------------
  const ownerA = await user("employer", "Owner A"), ownerB = await user("employer", "Owner B"), ownerC = await user("employer", "Owner C"), stranger = await user("student");
  const company = async (owner, name, status) =>
    (await op("insert into public.companies (owner_id, name, slug, verification_status, location) values ($1, $2, $3, $4, 'Chennai') returning id", [owner, name, name.toLowerCase().replace(/\W+/g, "-"), status]))[0].id;
  const cA = await company(ownerA, "Zoho Labs", "approved"), cB = await company(ownerB, "Acme Data", "approved"), cC = await company(ownerC, "Kiwi Works", "approved");
  const skill = async (name) => (await op("select id from public.skills where lower(name) = lower($1)", [name]))[0].id;
  const [python, sql, figma] = [await skill("Python"), await skill("SQL"), await skill("Figma")];
  const job = (co, owner, title, summary, o = {}) => aged(async () => (await op(
    `insert into public.jobs (company_id, created_by, title, summary, type, work_mode, employment, level, location, is_paid, pay_min, pay_max, pay_period, status, published_at, application_deadline)
     values ($1, $2, $3, $4, $5, $6, 'full_time', $7, $8, $9, $10, $11, $12, $13, now() - ($14 || ' hours')::interval, $15) returning id`,
    [co, owner, title, summary, o.type ?? "internship", o.mode ?? "remote", o.level ?? "internship", o.location ?? "Chennai", !!o.paid, o.paid ? 15000 : null, o.paid ? 20000 : null, o.paid ? "month" : null,
      o.status ?? "published", String(o.age ?? 1), o.deadline ?? null]))[0].id);
  const J1 = await job(cA, ownerA, "Python Developer Intern", "Build small data tools with Django and Flask.", { age: 1 });
  const J2 = await job(cB, ownerB, "Data Analyst Trainee", "Use Python and SQL to analyse weekly sales numbers.", { type: "job", mode: "hybrid", level: "entry", location: "Bengaluru", paid: true, age: 2 });
  const J3 = await job(cB, ownerB, "Graphic Designer", "Create posters and social media graphics for campaigns.", { type: "freelance", level: "entry", age: 3 });
  const J4 = await job(cA, ownerA, "Backend Engineer Intern", "Work on APIs and databases for our product.", { mode: "onsite", location: "Coimbatore", age: 4 });
  // the same rare word once in a title and once only in a summary: the title one must rank first even though it is OLDER
  const J8 = await job(cC, ownerC, "Zebra Handler Trainee", "Care for the animals at our sanctuary every morning.", { age: 30 });
  const J9 = await job(cC, ownerC, "Animal Keeper Assistant", "Daily care of the zebra herd and the other animals.", { age: 1 });
  const J6 = await job(cA, ownerA, "Python Draft Role", "Still being written, not public at all.", { status: "draft", age: 6 });
  const J7 = await job(cA, ownerA, "Python Expired Role", "The deadline of this listing has passed already.", { deadline: "2020-01-01T00:00:00Z", age: 7 });
  // Skills are fixture data here. (With 009 applied, changing the skills of a published listing sends it back to review, so this skips the triggers.)
  await aged(async () => { for (const [j, s] of [[J1, python], [J2, sql], [J3, figma], [J4, python]]) await op("insert into public.job_skills (job_id, skill_id) values ($1, $2)", [j, s]); });

  const search = async (uid, args = {}) => {
    const a = { q: null, type: null, mode: null, level: null, paid: null, location: null, category: null, limit: 12, offset: 0, ...args };
    return as(uid, `select job_id, score, total::int as total, is_fuzzy from public.search_jobs($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [a.q, a.type, a.mode, a.level, a.paid, a.location, a.category, a.limit, a.offset]);
  };
  const ids = (r) => (r.rows ?? []).map((x) => x.job_id);
  const has = (r, id) => ids(r).includes(id);

  // ---- exact matches and ranking ----------------------------------------------------------------------------------------------------
  const py = await search(null, { q: "python" });
  check("anon can call the search", !py.error, py.error);
  check("exact: title match first, then summary and skill matches", ids(py)[0] === J1 && has(py, J2) && has(py, J4) && ids(py).length === 3, JSON.stringify(ids(py)));
  check("exact: nothing is flagged as a typo guess", py.rows.every((r) => r.is_fuzzy === false));
  check("exact: total counts every match", py.rows.every((r) => r.total === 3));
  check("exact: scores are ordered, best first", py.rows.every((r, i) => i === 0 || py.rows[i - 1].score >= r.score));
  check("a draft and a listing past its deadline never appear for a visitor", !has(py, J6) && !has(py, J7));
  check("a stranger sees the same as a visitor", JSON.stringify(ids(await search(stranger, { q: "python" }))) === JSON.stringify(ids(py)));
  const own = await search(ownerA, { q: "python" });
  check("security invoker: the owner still sees their own expired listing in search, visitors and other people do not", has(own, J7) && !has(py, J7) && !has(await search(ownerB, { q: "python" }), J7), JSON.stringify(ids(own)));
  check("the status filter holds even for an owner who may see their own draft (drafts are not searchable)", !has(own, J6), JSON.stringify(ids(own)));
  const zebra = await search(null, { q: "zebra" });
  check("ranking: a title match beats a summary match even when the listing is older", JSON.stringify(ids(zebra)) === JSON.stringify([J8, J9]) && zebra.rows[0].score > zebra.rows[1].score, JSON.stringify(zebra.rows));
  check("company name match", JSON.stringify(ids(await search(null, { q: "zoho" })).sort()) === JSON.stringify([J1, J4].sort()));
  check("company name is not case sensitive", ids(await search(null, { q: "ACME" })).length === 2);
  check("a skill is found even when the words are not in the text", has(await search(null, { q: "figma" }), J3));
  check("stemmed words still match (the old search did)", has(await search(null, { q: "analysing" }), J2));
  check("websearch syntax works: quotes, minus and or", has(await search(null, { q: '"data tools"' }), J1) && !has(await search(null, { q: "python -django" }), J1) && ids(await search(null, { q: "figma or zoho" })).length === 3);

  const both = await search(null, { q: "zoho intern" });
  check("every word must match somewhere: company 'zoho' + title word 'intern' finds exactly the two Zoho internships", JSON.stringify(ids(both).sort()) === JSON.stringify([J1, J4].sort()) && both.rows.every((r) => r.is_fuzzy === false), JSON.stringify(ids(both)));
  check("skill + title word together (python + intern)", JSON.stringify(ids(await search(null, { q: "python intern" })).sort()) === JSON.stringify([J1, J4].sort()));
  const loose = await search(null, { q: "zoho graphic" });
  check("when no listing has every word, close matches on any word are offered and flagged", has(loose, J3) && has(loose, J1) && loose.rows.every((r) => r.is_fuzzy === true), JSON.stringify(ids(loose)));

  // ---- typo tolerance ---------------------------------------------------------------------------------------------------------------
  const typo = await search(null, { q: "pyhton" });
  check("typo: a swapped pair finds the Python listings", has(typo, J1) && has(typo, J4) && ids(typo).length === 2, JSON.stringify(ids(typo)));
  check("typo: results are flagged as close matches", typo.rows.length > 0 && typo.rows.every((r) => r.is_fuzzy === true));
  check("typo: a missing letter in a title word", has(await search(null, { q: "graphc" }), J3) && has(await search(null, { q: "analist" }), J2));
  check("typo: a company name is corrected too", has(await search(null, { q: "zohu" }), J1));
  check("typo: a skill is corrected too", has(await search(null, { q: "figmaa" }), J3));
  check("typo: nonsense finds nothing", ids(await search(null, { q: "zzzzqqxx" })).length === 0);
  check("typo: three letters off is too far (a 9-letter word with 3 wrong letters finds nothing)", ids(await search(null, { q: "pythonzzz" })).length === 0 && has(await search(null, { q: "pythonzz" }), J1));
  check("typo: a 5-letter word may be 1 letter off but not 2", has(await search(null, { q: "inten" }), J1) && ids(await search(null, { q: "intrr" })).length === 0);
  check("typo: a wrong first letter is not guessed", ids(await search(null, { q: "ython" })).length === 0);
  check("typo: words shorter than 4 letters are never corrected", ids(await search(null, { q: "pyt" })).length === 0 && ids(await search(null, { q: "sqk" })).length === 0 && ids(await search(null, { q: "dat" })).length === 0 && ids(await search(null, { q: "zoh" })).length === 0);
  const mixedQueries = ["python", "pyhton", "python pyhton", "zoho graphic", "figma", "grafic designer", "analist python"];
  const flags = await Promise.all(mixedQueries.map(async (q) => new Set((await search(null, { q })).rows.map((r) => r.is_fuzzy))));
  check("exact and typo results are never mixed in one answer", flags.every((f) => f.size <= 1), JSON.stringify(flags.map((f) => [...f])));
  check("a query with one good word and one misspelt word is answered as close matches, not as exact", (await search(null, { q: "python pyhton" })).rows.every((r) => r.is_fuzzy === true));
  check("typo results never include draft or expired listings", !has(typo, J6) && !has(typo, J7));

  // ---- filters, paging, limits --------------------------------------------------------------------------------------------------------
  check("filter: type", JSON.stringify(ids(await search(null, { q: "python", type: "job" }))) === JSON.stringify([J2]));
  check("filter: work mode", JSON.stringify(ids(await search(null, { q: "python", mode: "onsite" }))) === JSON.stringify([J4]));
  check("filter: level", JSON.stringify(ids(await search(null, { q: "python", level: "entry" }))) === JSON.stringify([J2]));
  check("filter: paid only", JSON.stringify(ids(await search(null, { q: "python", paid: true }))) === JSON.stringify([J2]));
  check("filter: paid = false means no filter, like the old search", ids(await search(null, { q: "python", paid: false })).length === 3);
  check("filter: location is a contains-match, not case sensitive", JSON.stringify(ids(await search(null, { q: "python", location: "coimba" }))) === JSON.stringify([J4]));
  check("filter: category", ids(await search(null, { q: "python", category: 999 })).length === 0);
  check("filters narrow the typo pass too", JSON.stringify(ids(await search(null, { q: "pyhton", mode: "onsite" }))) === JSON.stringify([J4]));
  check("filters decide the exact-or-typo mode among the filtered listings", ids(await search(null, { q: "python", type: "freelance" })).length === 0);
  const p1 = await search(null, { q: "python", limit: 2, offset: 0 }), p2 = await search(null, { q: "python", limit: 2, offset: 2 });
  check("paging: pages follow each other without overlap and keep the same total", ids(p1).length === 2 && ids(p2).length === 1 && new Set([...ids(p1), ...ids(p2)]).size === 3 && [...p1.rows, ...p2.rows].every((r) => r.total === 3));
  check("paging: past the end is an empty page, not an error", !(await search(null, { q: "python", offset: 50 })).error && ids(await search(null, { q: "python", offset: 50 })).length === 0);
  check("limit is clamped to 1 at least", ids(await search(null, { q: "python", limit: 0 })).length === 1 && ids(await search(null, { q: "python", limit: -5 })).length === 1);
  check("a negative offset is treated as 0", ids(await search(null, { q: "python", offset: -3 })).length === 3);

  // 55 extra listings prove the page-size ceiling; a near-miss listing proves exact and typo results are never mixed. Both are removed again.
  await aged(async () => op(
    `insert into public.jobs (company_id, created_by, title, summary, type, work_mode, employment, level, location, is_paid, status, published_at)
     select $1, $2, 'Massword Intern ' || g, 'Bulk fixture listing number ' || g, 'internship', 'remote', 'full_time', 'internship', 'Chennai', false, 'published', now() - (g || ' minutes')::interval
     from generate_series(1, 55) g`, [cA, ownerA]));
  const big = await search(null, { q: "massword", limit: 1000 });
  check("limit is clamped to 50 at most, and the total still counts every match", ids(big).length === 50 && big.rows.every((r) => r.total === 55), `${ids(big).length}`);
  const internBefore = (await search(null, { q: "intern" })).rows[0]?.total;
  const JN = await job(cB, ownerB, "Inter City Courier", "Carry parcels between the two depots each day.", { age: 5 });
  const exactOnly = await search(null, { q: "intern", limit: 50 });
  check("exact matches exist (57), so a near-miss spelling ('Inter') is not mixed in: the total stays 57 and nothing is flagged", internBefore === 57 && !has(exactOnly, JN) && exactOnly.rows.every((r) => r.total === internBefore && r.is_fuzzy === false), `${internBefore} ${exactOnly.rows[0]?.total}`);
  const nearOnly = await search(null, { q: "inter" });
  check("the near-miss listing is found by its own word", has(nearOnly, JN) && nearOnly.rows.every((r) => r.is_fuzzy === false));
  await op("delete from public.jobs where title like 'Massword Intern %' or id = $1", [JN]);

  // ---- hostile or odd input -----------------------------------------------------------------------------------------------------------
  const empty = [null, "", "   ", "\n\t"];
  check("empty or blank query returns nothing, no error", (await Promise.all(empty.map((q) => search(null, { q })))).every((r) => !r.error && r.rows.length === 0));
  check("% and _ in the query are not wildcards", ids(await search(null, { q: "%" })).length === 0 && ids(await search(null, { q: "____" })).length === 0 && ids(await search(null, { q: "z%" })).length === 0);
  check("% and _ in the location are not wildcards", ids(await search(null, { q: "python", location: "%" })).length === 0 && ids(await search(null, { q: "python", location: "C_ennai" })).length === 0);
  check("a backslash does not break the pattern", !(await search(null, { q: "python\\" })).error && !(await search(null, { q: "\\", location: "\\" })).error);
  const hostile = await search(null, { q: "'; drop table public.jobs; --" });
  check("SQL in the query is just text", !hostile.error && (await op("select count(*)::int n from public.jobs"))[0].n === 8);
  check("stop words only: no error", !(await search(null, { q: "the and of" })).error);
  check("a 5000-letter query is cut, not an error", !(await search(null, { q: "p".repeat(5000) })).error);
  check("unicode and emoji do not error", !(await search(null, { q: "பைதான் 🐍 पायथन" })).error);
  check("operators alone do not error", !(await search(null, { q: "- & | ! ( ) :*" })).error && !(await search(null, { q: '"' })).error);

  // ---- permissions and changes to nothing else ----------------------------------------------------------------------------------------------
  const meta = (await op(`select p.prosecdef as definer, p.provolatile as vol, p.proconfig as cfg from pg_proc p where p.oid = to_regprocedure($1)`, [SIG]))[0];
  check("it runs as the caller (not security definer), is stable, has an empty search_path", meta && meta.definer === false && meta.vol === "s" && meta.cfg?.length === 1 && meta.cfg[0] === 'search_path=""', JSON.stringify(meta));
  await db.exec("create role search_outsider nologin");
  const grants = (await op(`select has_function_privilege('anon', $1, 'execute') a, has_function_privilege('authenticated', $1, 'execute') b, has_function_privilege('search_outsider', $1, 'execute') c`, [SIG]))[0];
  check("anon and signed-in users may run it; any other role (the PUBLIC default) may not", grants.a === true && grants.b === true && grants.c === false, JSON.stringify(grants));
  check("it wrote nothing (no table changed by searching)", (await op("select count(*)::int n from public.jobs"))[0].n === 8);

  // ---- rollback and re-apply ------------------------------------------------------------------------------------------------------------
  const jobsBefore = (await op("select count(*)::int n from public.jobs"))[0].n;
  await db.exec(read("proposed", rollbackFile(MIG)));
  check("rollback removes the function", (await op("select to_regprocedure($1) is null as gone", [SIG]))[0].gone === true);
  check("rollback leaves the listings alone", (await op("select count(*)::int n from public.jobs"))[0].n === jobsBefore);
  check("the old full-text search still works after the rollback", (await op("select count(*)::int n from public.jobs where search @@ websearch_to_tsquery('english', 'python') and status = 'published'"))[0].n >= 2);
  await db.exec(read("proposed", proposedFile(MIG)));
  check("re-applying 017 after the rollback works", ids(await search(null, { q: "python" })).length === 3);
  await db.exec(read("proposed", proposedFile(MIG)));
  check("applying 017 twice is harmless", ids(await search(null, { q: "pyhton" })).length === 2);

  if (!done()) allOk = false;
}

await suite("017 on the base schema", false);
await suite("017 after 009-016", true);
console.log(allOk ? "\nALL SUITES PASSED" : "\nSOME CHECKS FAILED");
process.exit(allOk ? 0 : 1);
