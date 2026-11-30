/**
 * Migration 015 (a student deletes their own account): what is removed, what is kept, who is refused, atomicity and rollback.
 * LOCAL PGlite ONLY (see pglite-helpers.mjs). Two runs: 001-007 + 015 alone, and the full stack 009 + 010-014 + 015.
 * Run: npm run test:account-deletion
 */
import { makeDb, proposedFile, read, rollbackFile, runner } from "./pglite-helpers.mjs";

const MIG = /^20261118000015_.*\.sql$/;
let allOk = true;
const TEXT = "A real beginner friendly role with clear duties.";

async function suite(label, full) {
  console.log(`\n=========== ${label} ===========`);
  const db = await makeDb(full
    ? [/^20261105000009_/, /^20261112000010_/, /^20261112000011_/, /^20261115000012_/, /^20261115000013_/, /^20261117000014_/, MIG]
    : [MIG]);
  const { check, op, as, user, admin, aged, done } = runner(db);
  const has = async (table) => (await op("select to_regclass($1) is not null as ok", [table]))[0].ok;
  const n = async (sql, p = []) => (await op(sql, p))[0].n;
  const hasCommunity = await has("public.community_posts"), hasSettings = await has("public.user_settings"), hasTracking = await has("private.application_responses");

  // ---- people, a company, two live listings ------------------------------------------------------------------------
  const adm = await admin();
  const emp = await user("employer", "Eve Employer");
  const S = await user("student", "Asha Deleter"), T = await user("student", "Tara Bystander");
  const [co] = await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,'Del Co','del-co','approved') returning id", [emp]);
  const job = async (title) => aged(async () => (await op(`insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status,published_at)
    values ($1,$2,$3,'${TEXT}','internship','remote','full_time','internship','Chennai',false,'published',now()) returning id`, [co.id, emp, title]))[0].id);
  const j1 = await job("Del Job One"), j2 = await job("Del Job Two");

  // ---- Asha's data, in every place a student's data lives -----------------------------------------------------------
  await op("update public.profiles set full_name='Asha Deleter' where id=$1", [S]);
  await op("update public.student_profiles set college='ABC College', degree='B.Tech' where profile_id=$1", [S]);
  const [sk] = await op("select id from public.skills limit 1");
  await op("insert into public.student_skills (student_id, skill_id) values ($1,$2)", [S, sk.id]);
  const resume = (s, f) => op("insert into public.resumes (student_id,label,storage_path,file_name,mime_type,size_bytes) values ($1,'CV',$2,$3,'application/pdf',1000)", [s, `${s}/${f}`, f]);
  await resume(S, "cv.pdf"); await resume(T, "cv.pdf");
  await op("insert into storage.objects (bucket_id, name) values ('resumes', $1), ('resumes', $2)", [`${S}/cv.pdf`, `${T}/cv.pdf`]);
  const apply = async (student, jobId) => { const r = await as(student, "insert into public.applications (job_id, student_id) values ($1,$2) returning id", [jobId, student]); if (r.error) throw new Error(r.error); return r.rows[0].id; };
  const aS1 = await apply(S, j1), aS2 = await apply(S, j2), aT1 = await apply(T, j1);
  await as(emp, "update public.applications set status='under_review' where id=$1", [aS1]);
  await op("insert into public.interviews (application_id, scheduled_by, scheduled_at, mode) values ($1,$2, now() + interval '2 days', 'phone')", [aS1, emp]);
  await op("insert into public.saved_jobs (student_id, job_id) values ($1,$2)", [S, j2]);
  await op("insert into public.reports (reporter_id, job_id, reason, details) values ($1,$2,'other','This is a long enough detail text for the check.')", [S, j1]);
  let pS, pT;
  if (hasCommunity) {
    pS = (await op("insert into public.community_posts (author_id,title,body) values ($1,'Asha asks','Body text of Asha question') returning id", [S]))[0].id;
    pT = (await op("insert into public.community_posts (author_id,title,body) values ($1,'Tara shares','Body text of Tara tips') returning id", [T]))[0].id;
    await op("insert into public.community_comments (post_id,author_id,body) values ($1,$2,'Asha comments on Tara'), ($3,$4,'Tara replies under Asha')", [pT, S, pS, T]);
    await op("insert into public.community_likes (post_id,user_id) values ($1,$2), ($3,$4)", [pT, S, pS, T]);
    await op("insert into public.community_bookmarks (post_id,user_id) values ($1,$2)", [pT, S]);
    await op("insert into public.community_reports (post_id,reporter_id,reason) values ($1,$2,'spam')", [pT, S]);
  }
  if (hasSettings) await op("insert into public.user_settings (user_id) values ($1)", [S]);

  const mine = async (uid, apps) => ({
    profiles: await n("select count(*)::int n from public.profiles where id=$1", [uid]),
    student_profiles: await n("select count(*)::int n from public.student_profiles where profile_id=$1", [uid]),
    skills: await n("select count(*)::int n from public.student_skills where student_id=$1", [uid]),
    resumes: await n("select count(*)::int n from public.resumes where student_id=$1", [uid]),
    applications: await n("select count(*)::int n from public.applications where student_id=$1", [uid]),
    interviews: await n("select count(*)::int n from public.interviews where application_id = any($1::uuid[])", [apps]),
    saved: await n("select count(*)::int n from public.saved_jobs where student_id=$1", [uid]),
    notifications: await n("select count(*)::int n from public.notifications where user_id=$1", [uid]),
    reports: await n("select count(*)::int n from public.reports where reporter_id=$1", [uid]),
    ...(hasCommunity ? {
      posts: await n("select count(*)::int n from public.community_posts where author_id=$1", [uid]),
      comments: await n("select count(*)::int n from public.community_comments where author_id=$1", [uid]),
      likes: await n("select count(*)::int n from public.community_likes where user_id=$1", [uid]),
      bookmarks: await n("select count(*)::int n from public.community_bookmarks where user_id=$1", [uid]),
      community_reports: await n("select count(*)::int n from public.community_reports where reporter_id=$1", [uid]),
    } : {}),
    ...(hasSettings ? { settings: await n("select count(*)::int n from public.user_settings where user_id=$1", [uid]) } : {}),
    ...(hasTracking ? { responses: await n("select count(*)::int n from private.application_responses where application_id = any($1::uuid[])", [apps]) } : {}),
    users: await n("select count(*)::int n from auth.users where id=$1", [uid]),
  });
  const before = await mine(S, [aS1, aS2]);
  check("before: Asha has data in every table (so 'gone' below means something)", Object.values(before).every((v) => v >= 1), JSON.stringify(before));

  // ---- who is refused, and nothing changes when they are ----------------------------------------------------------------
  console.log("\n== refusals");
  const attempt = (uid) => as(uid, "select public.delete_my_account()");
  const anon = await attempt(null);
  check("a logged-out visitor cannot call it", !!anon.error && /permission denied/i.test(anon.error), anon.error);
  const byEmployer = await attempt(emp);
  check("an employer is refused (their company and listings are tied to other people's data)", !!byEmployer.error && byEmployer.code === "42501", JSON.stringify(byEmployer));
  const byAdmin = await attempt(adm);
  check("an admin is refused", !!byAdmin.error && byAdmin.code === "42501", JSON.stringify(byAdmin));
  check("employer and admin are still there", (await n("select count(*)::int n from auth.users where id = any($1::uuid[])", [[emp, adm]])) === 2);
  const withFiles = await attempt(S);
  check("a student whose resume FILES still exist is refused, so no file is ever orphaned", !!withFiles.error && withFiles.code === "P0001" && /files first/i.test(withFiles.error), JSON.stringify(withFiles));
  check("the refused attempt changed nothing", JSON.stringify(await mine(S, [aS1, aS2])) === JSON.stringify(before));
  check("a refused attempt leaves no counter row", (await n("select count(*)::int n from private.account_deletions")) === 0);

  // ---- atomic: if the delete fails halfway, nothing is lost and nothing is counted -----------------------------------------
  console.log("\n== atomic");
  await op("delete from storage.objects where name = $1", [`${S}/cv.pdf`]); // the app has removed the file through the Storage API
  await aged(() => op("insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status) values ($1,$2,'Odd job',$3,'internship','remote','full_time','internship','Chennai',false,'draft')", [co.id, S, TEXT]));
  const blocked = await attempt(S);
  check("an odd account that owns a listing (RESTRICT) cannot be deleted, and the error is clear enough to act on", !!blocked.error, JSON.stringify(blocked));
  check("...and nothing was removed or counted (one transaction)", JSON.stringify(await mine(S, [aS1, aS2])) === JSON.stringify(before) && (await n("select count(*)::int n from private.account_deletions")) === 0);
  await op("delete from public.jobs where title='Odd job'");

  // ---- the deletion itself --------------------------------------------------------------------------------------------------
  console.log("\n== deletion");
  const tBefore = await mine(T, [aT1]);
  const deleted = await attempt(S);
  check("Asha deletes her account", !deleted.error, JSON.stringify(deleted));
  const after = await mine(S, [aS1, aS2]);
  check("everything of Asha's is gone from every table", Object.values(after).every((v) => v === 0), JSON.stringify(after));
  check("the employer, the company and both listings are untouched", (await n("select count(*)::int n from public.jobs where company_id=$1", [co.id])) === 2 && (await n("select count(*)::int n from public.companies where id=$1", [co.id])) === 1 && (await n("select count(*)::int n from auth.users where id=$1", [emp])) === 1);
  const tAfter = await mine(T, [aT1]);
  check("another student's data is untouched (profile, application, resume row)", tAfter.profiles === tBefore.profiles && tAfter.applications === tBefore.applications && tAfter.resumes === tBefore.resumes && tAfter.users === 1);
  check("another student's FILE is untouched", (await n("select count(*)::int n from storage.objects where name=$1", [`${T}/cv.pdf`])) === 1);
  if (hasCommunity) {
    check("Tara's own post survives; Asha's comment under it is gone", (await n("select count(*)::int n from public.community_posts where id=$1", [pT])) === 1 && (await n("select count(*)::int n from public.community_comments where post_id=$1", [pT])) === 0);
    check("Asha's own post is gone, and so are the replies other people wrote under it (documented)", (await n("select count(*)::int n from public.community_posts where id=$1", [pS])) === 0 && (await n("select count(*)::int n from public.community_comments where post_id=$1", [pS])) === 0);
  }
  check("nobody else's application was lost", (await n("select count(*)::int n from public.applications")) === 1);
  const counter = await op("select * from private.account_deletions");
  check("one counter row: when and which role, and nothing that identifies the person", counter.length === 1 && counter[0].role === "student" && Object.keys(counter[0]).sort().join() === "deleted_at,id,role", JSON.stringify(counter));
  const again = await attempt(S);
  check("the deleted person's still-valid token cannot do anything more (refused, no second counter row)", !!again.error && again.code === "42501" && (await n("select count(*)::int n from private.account_deletions")) === 1, JSON.stringify(again));
  const tara = await attempt(T);
  check("Tara is refused while her own file exists (her check is about her folder only)", !!tara.error && tara.code === "P0001");
  ok(done());
  await db.close();
}

async function rollback() {
  console.log("\n=========== rollback ===========");
  const db = await makeDb([MIG]);
  const { check, op, user, done } = runner(db);
  const present = async () => (await op("select to_regprocedure('public.delete_my_account()') is not null as fn, to_regclass('private.account_deletions') is not null as tbl"))[0];
  const before = await present();
  check("before the rollback the function and the table exist (so the check below can fail)", before.fn && before.tbl, JSON.stringify(before));
  const s = await user("student");
  let err = null; try { await db.exec(read("proposed", rollbackFile(MIG))); } catch (e) { err = e.message; }
  check("the rollback runs", !err, err ?? "");
  const after = await present();
  check("after the rollback the function and the table are gone", !after.fn && !after.tbl, JSON.stringify(after));
  check("the rollback touched no account", (await op("select count(*)::int n from auth.users where id=$1", [s]))[0].n === 1);
  let again = null; try { await db.exec(read("proposed", proposedFile(MIG))); } catch (e) { again = e.message; }
  check("the migration can be applied again, and twice", !again);
  let twice = null; try { await db.exec(read("proposed", proposedFile(MIG))); } catch (e) { twice = e.message; }
  check("applying it a second time changes nothing and does not fail", !twice);
  ok(done());
  await db.close();
}
function ok(v) { if (!v) allOk = false; }
const guarded = async (name, fn) => { try { await fn(); } catch (e) { console.log(`  FAIL  ${name} crashed: ${String(e.message ?? e).slice(0, 300)}`); allOk = false; } };
await guarded("suite base", () => suite("migration 015 on top of 001-007 only", false));
await guarded("suite full", () => suite("migration 015 on top of 009 + 010-014", true));
await guarded("rollback", rollback);
console.log(allOk ? "\nALL SUITES PASSED" : "\nSOME CHECKS FAILED");
process.exit(allOk ? 0 : 1);
