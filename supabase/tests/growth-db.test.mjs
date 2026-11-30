/**
 * Featured listings (025) and college placement dashboards (026). Local PGlite only, never a real project.
 * Run: npm run test:growth-db. Two suites: alone, and after 009-024. QUICK=1 runs only the first.
 */
import { makeDb, proposedFile, read, rollbackFile, runner } from "./pglite-helpers.mjs";

const ALL = [/000009_/, /000010_/, /000011_/, /000012_/, /000013_/, /000014_/, /000015_/, /000016_/, /000017_/, /000018_/, /000019_/, /000020_/, /000021_/, /000022_/, /000023_/, /000024_/];

async function suite(label, before) {
  console.log(`\n=========== ${label} ===========`);
  const db = await makeDb([...before, /000025_/, /000026_/]);
  const t = runner(db);
  const { check, op, as, user, admin, aged } = t;
  const adm = await admin(), emp = await user("employer", "Emp"), s1 = await user("student", "Asha Rao"), s2 = await user("student", "Ravi Kumar"), s3 = await user("student", "Hidden Student");
  const officer = await user("employer", "Placement Officer"), other = await user("employer", "Other College Officer");
  const co = (await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,'Emp Co','emp-co','approved') returning id", [emp]))[0].id;
  const job = (title, status, deadline = null) => aged(async () => (await op(
    `insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status,published_at,application_deadline)
     values ($1,$2,$3,'A real beginner friendly role with clear duties.','internship','remote','full_time','internship','Bengaluru',false,$4::public.job_status,
     case when $4::public.job_status = 'published' then now() end, $5) returning id`, [co, emp, title, status, deadline]))[0].id);
  const live = await job("Live role", "published"), draft = await job("Draft role", "draft"), expired = await job("Expired role", "published", new Date(Date.now() - 86400000).toISOString());

  // ---------- 025 featured listings ----------
  const feature = (uid, j, days = 7, note = "Invoice 12 paid") => as(uid, "select public.admin_feature_job($1,$2,$3) u", [j, days, note]);
  check("025: an employer cannot feature (not even their own listing)", !!(await feature(emp, live)).error);
  check("025: a student cannot feature", !!(await feature(s1, live)).error);
  check("025: a visitor cannot feature", !!(await feature(null, live)).error);
  check("025: an admin features a live listing for 7 days", !(await feature(adm, live)).error && (await op("select (featured_until > now() + interval '6 days') ok from public.job_features where job_id=$1", [live]))[0]?.ok === true);
  check("025: drafts cannot be featured", !!(await feature(adm, draft)).error);
  check("025: expired listings cannot be featured", !!(await feature(adm, expired)).error);
  for (const d of [0, 61, -1]) check(`025: ${d} days is refused (1-60 only)`, !!(await feature(adm, live, d)).error);
  check("025: a visitor sees which listing is featured", (await as(null, "select job_id from public.job_features")).rows?.length === 1);
  check("025: a visitor cannot see the admin's note", !!(await as(null, "select note from public.job_features")).error);
  check("025: a signed-in student cannot see the note either", !!(await as(s1, "select note from public.job_features")).error);
  check("025: even the admin cannot read the note through the table", !!(await as(adm, "select note from public.job_features")).error);
  check("025: an admin sees the note through the admin function", (await as(adm, "select note from public.admin_featured_jobs()")).rows?.[0]?.note === "Invoice 12 paid");
  check("025: the admin list is refused to employers", !!(await as(emp, "select * from public.admin_featured_jobs()")).error);
  check("025: nobody writes the table directly (not even the owner)", !!(await as(emp, "insert into public.job_features (job_id, featured_until) values ($1, now() + interval '90 days')", [live])).error);
  await as(emp, "update public.job_features set featured_until = now() + interval '1 year'");
  await as(emp, "delete from public.job_features");
  check("025: blanket updates and deletes by others change nothing", (await op("select (featured_until < now() + interval '8 days') ok from public.job_features where job_id=$1", [live]))[0]?.ok === true);
  await op("update public.job_features set featured_until = now() - interval '1 minute' where job_id=$1", [live]);
  check("025: an ended feature is hidden from visitors", (await as(null, "select job_id from public.job_features")).rows?.length === 0);
  await feature(adm, live, 3);
  await aged(() => op("update public.jobs set status = 'closed' where id=$1", [live])); // fixture: migration 009 guards status changes
  check("025: a closed listing is no longer shown as featured", (await as(null, "select job_id from public.job_features")).rows?.length === 0);
  await aged(() => op("update public.jobs set status = 'published' where id=$1", [live]));
  check("025: an admin can remove a feature", !(await as(adm, "select public.admin_unfeature_job($1)", [live])).error && (await op("select count(*)::int n from public.job_features"))[0].n === 0);

  // ---------- 026 college dashboards ----------
  check("026: only admins add colleges", !!(await as(officer, "select public.admin_add_college('PSG Tech','Coimbatore')")).error);
  const psg = (await as(adm, "select public.admin_add_college('PSG College of Technology','Coimbatore') id")).rows?.[0]?.id;
  const rvce = (await as(adm, "select public.admin_add_college('RV College of Engineering','Bengaluru') id")).rows?.[0]?.id;
  check("026: an admin adds colleges", !!psg && !!rvce);
  check("026: the same college twice is refused", !!(await as(adm, "select public.admin_add_college('PSG College of Technology','Coimbatore')")).error);
  check("026: anyone can read the college list (students pick theirs)", (await as(null, "select id from public.colleges")).rows?.length === 2);
  check("026: an officer cannot add themselves as staff", !!(await as(officer, "select public.admin_add_college_staff($1, $2)", [psg, `${officer}@t.test`])).error);
  check("026: an admin adds an officer by e-mail", (await as(adm, "select public.admin_add_college_staff($1, $2) ok", [psg, `${officer}@t.test`.toUpperCase()])).rows?.[0]?.ok === true);
  check("026: an unknown e-mail is reported, not invented", (await as(adm, "select public.admin_add_college_staff($1, 'nobody@x.test') ok", [psg])).rows?.[0]?.ok === false);
  await as(adm, "select public.admin_add_college_staff($1, $2)", [rvce, `${other}@t.test`]);
  check("026: nobody inserts staff directly", !!(await as(officer, "insert into public.college_staff (college_id, user_id) values ($1,$2)", [rvce, officer])).error);

  const consent = (uid, college, share = false) => as(uid, "insert into public.college_consents (student_id, college_id, share_name) values ($1,$2,$3)", [uid, college, share]);
  check("026: a student shares progress with their college", !(await consent(s1, psg, true)).error);
  check("026: a student can share without showing their name", !(await consent(s2, psg, false)).error);
  check("026: one college per student", !!(await consent(s1, rvce)).error);
  check("026: nobody can share for someone else", !!(await as(s1, "insert into public.college_consents (student_id, college_id) values ($1,$2)", [s3, psg])).error);
  check("026: an employer cannot 'consent'", !!(await consent(emp, psg)).error);
  check("026: staff cannot read consent rows directly", (await as(officer, "select * from public.college_consents")).rows?.length === 0);
  check("026: another student cannot read my consent", (await as(s2, "select * from public.college_consents where student_id=$1", [s1])).rows?.length === 0);

  const app = async (s, j) => (await as(s, "insert into public.applications (job_id, student_id) values ($1,$2) returning id", [j, s])).rows?.[0]?.id;
  await app(s1, live); await app(s2, live); await app(s3, live);
  const summary = async (uid, college) => as(uid, "select * from public.college_summary($1)", [college]);
  const sm = (await summary(officer, psg)).rows?.[0];
  check("026: the officer sees counts for consenting students only (2 students, 2 applications)", sm?.students === 2 && sm?.applications === 2 && sm?.applied_students === 2, JSON.stringify(sm));
  check("026: an officer of another college is refused", !!(await summary(other, psg)).error);
  check("026: a student is refused", !!(await summary(s1, psg)).error);
  check("026: an employer is refused", !!(await summary(emp, psg)).error);
  check("026: a visitor is refused", !!(await summary(null, psg)).error);
  check("026: an admin may look", !(await summary(adm, psg)).error);
  const named = (await as(officer, "select * from public.college_named_students($1)", [psg])).rows ?? [];
  check("026: names only of students who agreed to show them", named.length === 1 && named[0].full_name === "Asha Rao" && named[0].applications === 1, JSON.stringify(named));
  check("026: the named list has numbers only (no companies, résumés or contacts)", Object.keys(named[0] ?? {}).sort().join(",") === "applications,full_name,graduation_year,interviews,last_applied,selected");
  await op("update public.profiles set is_suspended = true where id=$1", [officer]);
  check("026: a suspended officer is refused", !!(await summary(officer, psg)).error);
  await op("update public.profiles set is_suspended = false where id=$1", [officer]);
  check("026: the student can stop sharing their name", !(await as(s1, "update public.college_consents set share_name=false where student_id=$1", [s1])).error
    && (await as(officer, "select * from public.college_named_students($1)", [psg])).rows?.length === 0);
  await as(s2, "update public.college_consents set college_id = $1", [rvce]);
  await as(s2, "delete from public.college_consents");
  check("026: blanket changes by another student do not touch my consent", (await op("select college_id from public.college_consents where student_id=$1", [s1]))[0]?.college_id === psg);
  check("026: the student can stop sharing completely", !(await as(s1, "delete from public.college_consents where student_id=$1", [s1])).error
    && (await summary(officer, psg)).rows?.[0]?.students === 0, "s2 also removed own row above");
  check("026: an admin removes an officer", !(await as(adm, "select public.admin_remove_college_staff($1,$2)", [psg, officer])).error && !!(await summary(officer, psg)).error);
  await op("delete from auth.users where id=$1", [s2]);
  check("026: consents go with the account", (await op("select count(*)::int n from public.college_consents where student_id=$1", [s2]))[0].n === 0);

  // ---------- rollbacks ----------
  for (const re of [/000026_/, /000025_/]) await db.exec(read("proposed", rollbackFile(re)));
  const gone = (await op("select to_regclass('public.colleges') a, to_regclass('public.college_consents') b, to_regclass('public.job_features') c, to_regprocedure('public.admin_feature_job(uuid,integer,text)') d, to_regprocedure('public.admin_featured_jobs()') e"))[0];
  check("rollbacks remove 026 and 025 completely", Object.values(gone).every((v) => v === null), JSON.stringify(gone));
  check("rollbacks keep listings and applications", (await op("select count(*)::int n from public.applications"))[0].n >= 1);
  for (const re of [/000025_/, /000026_/]) await db.exec(read("proposed", proposedFile(re)));
  check("025 and 026 apply again after the rollbacks", (await op("select to_regclass('public.colleges') a"))[0].a !== null);
  return t.done();
}

const ok1 = await suite("025 + 026 alone", []);
const ok2 = process.env.QUICK ? true : await suite("025 + 026 after 009-024", ALL);
process.exit(ok1 && ok2 ? 0 : 1);
