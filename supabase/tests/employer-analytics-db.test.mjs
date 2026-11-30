/**
 * Employer analytics (proposed migration 021, needs 014) security and correctness test. Local PGlite only, never a real project.
 * Run: npm run test:employer-analytics-db. Two suites: 014 + 021, and 009-020 + 021. QUICK=1 runs only the first.
 */
import { makeDb, proposedFile, read, rollbackFile, runner } from "./pglite-helpers.mjs";

const ALL = [/000009_/, /000010_/, /000011_/, /000012_/, /000013_/, /000014_/, /000015_/, /000016_/, /000017_/, /000018_/, /000019_/, /000020_/];

async function suite(label, before, tz) {
  console.log(`\n=========== ${label} (database time zone ${tz}) ===========`);
  const db = await makeDb([...before, /000021_/]);
  await db.exec(`set timezone = '${tz}'`);
  const t = runner(db);
  const { check, op, as, user, admin, aged } = t;
  const adm = await admin(), e1 = await user("employer", "Emp One"), e2 = await user("employer", "Emp Two");
  const s1 = await user("student", "Asha"), s2 = await user("student", "Ravi"), s3 = await user("student", "Kavi");
  const company = async (owner, slug) => (await op("insert into public.companies (owner_id,name,slug,verification_status) values ($1,$2,$2,'approved') returning id", [owner, slug]))[0].id;
  const c1 = await company(e1, "one-co"), c2 = await company(e2, "two-co");
  const job = async (co, owner, title, status, deadline = null) => aged(async () => (await op(
    `insert into public.jobs (company_id,created_by,title,summary,type,work_mode,employment,level,location,is_paid,status,published_at,application_deadline)
     values ($1,$2,$3,'A real beginner friendly role with clear duties.','internship','remote','full_time','internship','Bengaluru',false,$4::public.job_status,
     case when $4::public.job_status = 'published' then now() end, $5) returning id`, [co, owner, title, status, deadline]))[0].id);
  const j1 = await job(c1, e1, "Live One", "published"), j2 = await job(c2, e2, "Live Two", "published");
  const draft = await job(c1, e1, "Draft One", "draft"), expired = await job(c1, e1, "Expired", "published", new Date(Date.now() - 86400000).toISOString());
  const view = (uid, id) => as(uid, "select public.record_job_view($1)", [id]);
  const views = async (id) => (await op("select coalesce(sum(views),0)::int n from public.job_view_days where job_id=$1", [id]))[0].n;

  check("a visitor's view is counted", !(await view(null, j1)).error && (await views(j1)) === 1);
  await view(s1, j1);
  check("a student's view is counted", (await views(j1)) === 2);
  await view(e1, j1);
  check("the owner's own view is not counted", (await views(j1)) === 2);
  await view(e2, j1);
  check("another employer's view is counted", (await views(j1)) === 3);
  await view(null, draft); await view(null, expired); await view(null, null);
  check("drafts, expired listings and empty ids are not counted", (await views(draft)) === 0 && (await views(expired)) === 0);
  const day = (await op("select day::text d from public.job_view_days where job_id=$1", [j1]))[0].d;
  const ist = (await op("select ((now() at time zone 'Asia/Kolkata')::date)::text d"))[0].d;
  check("views are stored per India day, whatever the database time zone", day === ist, `${day} vs ${ist}`);
  check("one row per listing per day", (await op("select count(*)::int n from public.job_view_days where job_id=$1", [j1]))[0].n === 1);
  await op("update public.job_view_days set views = 4999 where job_id=$1", [j1]);
  await view(null, j1);
  const atCap = await view(null, j1);
  check("at most 5000 views per listing per day, and a view at the cap is not an error", (await views(j1)) === 5000 && !atCap.error, atCap.error);
  check("nothing about the visitor is stored", (await op("select column_name from information_schema.columns where table_schema='public' and table_name='job_view_days' order by 1")).map((r) => r.column_name).join(",") === "day,job_id,views");

  check("the owner reads own view counts", (await as(e1, "select views from public.job_view_days where job_id=$1", [j1])).rows?.length === 1);
  check("another employer cannot read them", (await as(e2, "select 1 from public.job_view_days where job_id=$1", [j1])).rows?.length === 0);
  check("a student cannot read them", (await as(s1, "select 1 from public.job_view_days")).rows?.length === 0);
  check("an admin can read them", (await as(adm, "select 1 from public.job_view_days where job_id=$1", [j1])).rows?.length === 1);
  check("a visitor cannot read the table", !!(await as(null, "select 1 from public.job_view_days")).error);
  check("the owner cannot write counts directly", !!(await as(e1, "insert into public.job_view_days (job_id, day, views) values ($1, current_date - 1, 999)", [j1])).error);
  await as(e1, "update public.job_view_days set views = 1");
  await as(e2, "delete from public.job_view_days");
  check("blanket updates and deletes by employers change nothing", (await views(j1)) === 5000);

  // response times: real flows through 014's trigger, then time is moved back
  const apply = async (s, j) => (await as(s, "insert into public.applications (job_id, student_id) values ($1,$2) returning id", [j, s])).rows[0].id;
  const a1 = await apply(s1, j1), a2 = await apply(s2, j1), b1 = await apply(s1, j2);
  await apply(s3, j1); // a third application that gets no answer
  await as(e1, "update public.applications set status='under_review' where id=$1", [a1]);
  await as(e1, "update public.applications set status='shortlisted' where id=$1", [a2]);
  await op("update private.application_responses set responded_at = now() where application_id in ($1,$2)", [a1, a2]);
  await aged(async () => {
    await op("update public.applications set applied_at = now() - interval '10 hours' where id=$1", [a1]);
    await op("update public.applications set applied_at = now() - interval '30 hours' where id=$1", [a2]);
  });
  const mine = await as(e1, "select job_id, applications::int, answered::int, median_hours::float8 m from public.my_listing_response_times()");
  const r1 = mine.rows?.find((r) => r.job_id === j1);
  check("response times: own listing, 3 applications, 2 answered", r1?.applications === 3 && r1?.answered === 2, JSON.stringify(r1));
  check("response times: the median of 10 h and 30 h is 20 h", Math.abs((r1?.m ?? 0) - 20) < 0.2, String(r1?.m));
  check("response times: only the caller's own listings", !(mine.rows ?? []).some((r) => r.job_id === j2));
  check("response times: a student gets nothing", (await as(s1, "select * from public.my_listing_response_times()")).rows?.length === 0);
  check("response times: a visitor cannot call it", !!(await as(null, "select * from public.my_listing_response_times()")).error);
  check("response times return numbers only, no student columns", (await op("select pg_get_function_result('public.my_listing_response_times()'::regprocedure) r"))[0].r.includes("median_hours") && !(await op("select pg_get_function_result('public.my_listing_response_times()'::regprocedure) r"))[0].r.includes("student"));
  await as(e2, "update public.applications set status='under_review' where id=$1", [b1]);

  await op("delete from public.jobs where id=$1", [j1]);
  check("view counts go with the listing", (await views(j1)) === 0);

  await db.exec(read("proposed", rollbackFile(/000021_/)));
  check("rollback removes the table and both functions", (await op("select to_regclass('public.job_view_days') t, to_regprocedure('public.record_job_view(uuid)') f, to_regprocedure('public.my_listing_response_times()') g"))
    .every((r) => r.t === null && r.f === null && r.g === null));
  check("rollback keeps 014's response records", (await op("select count(*)::int n from private.application_responses"))[0].n >= 1);
  await db.exec(read("proposed", proposedFile(/000021_/)));
  check("021 applies again after the rollback", (await op("select to_regclass('public.job_view_days') t"))[0].t !== null);
  return t.done();
}

// Two far-apart zones (UTC+14 and UTC-12): at every hour of the day at least one of them is on a different date than India.
const ok1 = await suite("014 + 021", [/000014_/], "Pacific/Kiritimati");
const ok2 = process.env.QUICK ? true : await suite("009-020 + 021", ALL, "Etc/GMT+12");
process.exit(ok1 && ok2 ? 0 : 1);
