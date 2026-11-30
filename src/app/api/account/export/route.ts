import { sharedRateLimit } from "@/lib/security/shared-rate-limit";
import { NextResponse, type NextRequest } from "next/server";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { tooManyMessage } from "@/lib/security/rate-limit";
import { exportFileName, section, shapeExport, type Section } from "@/lib/account/export-shape";
import { chunk, mergePaged, readAllPages, type PageResult } from "@/lib/account/paged-read";

/**
 * GET /api/account/export — a JSON copy of the signed-in person's own data.
 *
 * Every query runs as the user (no service role), so row-level security decides what comes back. Employers get their
 * company and listings but never candidates' applications. Nothing is cached.
 */
export async function GET(request: NextRequest) {
  const noStore = { "Cache-Control": "no-store" };
  // A page on another website must not be able to start this download for a signed-in visitor.
  if (request.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: "Not allowed." }, { status: 403, headers: noStore });

  const viewer = await getViewer();
  if (!viewer || viewer.isSuspended || !viewer.onboarded || (viewer.role !== "student" && viewer.role !== "employer")) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: noStore });
  }
  const limit = await sharedRateLimit("export", 5, 60 * 60 * 1000, viewer.id);
  if (!limit.ok) return NextResponse.json({ error: tooManyMessage(limit) }, { status: 429, headers: { ...noStore, "Retry-After": String(limit.retryAfterSec) } });

  const supabase = await createClient();
  const uid = viewer.id;
  const sections: Record<string, Section> = {};

  // Every section is read page by page, in a fixed order, so a person with more rows than the hosted API returns per request still gets
  // a complete file (see src/lib/account/paged-read.ts). `order` must name a unique key of the table, or pages could overlap.
  const by = (table: string, column: string, value: string, order: string[], select = "*") =>
    readAllPages((from, to) => {
      let query = supabase.from(table).select(select).eq(column, value);
      for (const col of order) query = query.order(col);
      // The select text is only known at run time, so the library cannot type the rows; the answer has the plain { data, error } shape we need.
      return query.range(from, to) as unknown as PromiseLike<PageResult>;
    }).then(section);
  const mine = (table: string, column: string, order: string[], select = "*") => by(table, column, uid, order, select);
  const reportColumns = "id, job_id, company_id, reason, details, status, created_at";

  if (viewer.role === "student") {
    const [profile, student, skills, resumes, apps, saved, notes, reports, settings, posts, comments, likes, bookmarks, postReports, savedSearches, resumeDraft, interviewPrep, collegeConsent, aiConsent] = await Promise.all([
      mine("profiles", "id", ["id"]),
      mine("student_profiles", "profile_id", ["profile_id"]),
      mine("student_skills", "student_id", ["student_id", "skill_id"], "*, skills(name)"),
      mine("resumes", "student_id", ["id"]),
      mine("applications", "student_id", ["id"]),
      mine("saved_jobs", "student_id", ["student_id", "job_id"]),
      mine("notifications", "user_id", ["id"]),
      mine("reports", "reporter_id", ["id"], reportColumns),
      mine("user_settings", "user_id", ["user_id"]),
      // Community data is part of "everything we hold about you", and it is exactly what account deletion removes.
      mine("community_posts", "author_id", ["id"]),
      mine("community_comments", "author_id", ["id"]),
      mine("community_likes", "user_id", ["post_id", "user_id"]),
      mine("community_bookmarks", "user_id", ["post_id", "user_id"]),
      mine("community_reports", "reporter_id", ["id"], "id, post_id, reason, details, status, created_at"),
      // Proposed migrations 018-020 (built 2026-11-29). A missing table shows as "unavailable", the rest of the file still downloads.
      mine("saved_searches", "student_id", ["id"]),
      mine("resume_drafts", "student_id", ["student_id"]),
      mine("interview_prep", "student_id", ["student_id", "key"]),
      mine("college_consents", "student_id", ["student_id"]),
      mine("ai_consents", "student_id", ["student_id"]),
    ]);
    // Interviews hang off applications (they have no student column), so look them up by this student's own application ids,
    // in groups of 100 so the request address stays short. If the applications could not be read, the interviews cannot be found either.
    const interviews: Section =
      "rows" in apps
        ? section(mergePaged(await Promise.all(chunk(apps.rows.map((a) => String(a.id)), 100).map((ids) =>
            readAllPages((from, to) => supabase.from("interviews").select("*").in("application_id", ids).order("id").range(from, to) as unknown as PromiseLike<PageResult>)))))
        : { unavailable: true };
    Object.assign(sections, {
      profile, student_profile: student, skills, resumes, applications: apps, saved_jobs: saved, interviews,
      notifications: notes, reports_you_sent: reports, settings,
      community_posts: posts, community_comments: comments, community_likes: likes,
      community_bookmarks: bookmarks, community_reports_you_sent: postReports,
      saved_searches: savedSearches, resume_builder_draft: resumeDraft, interview_prep: interviewPrep, college_sharing: collegeConsent, ai_consent: aiConsent,
      // What the AI saw and said for this student (migration 027); "unavailable" when 027 is missing.
      ai_uses: await supabase.rpc("my_ai_uses").then((r) => (r.error ? { unavailable: true } : section({ data: (r.data ?? []) as Record<string, unknown>[], error: null }))),
    });
  } else {
    const [profile, employer, notes, reports, settings] = await Promise.all([
      mine("profiles", "id", ["id"]),
      mine("employer_profiles", "profile_id", ["profile_id"]),
      mine("notifications", "user_id", ["id"]),
      mine("reports", "reporter_id", ["id"], reportColumns),
      mine("user_settings", "user_id", ["user_id"]),
    ]);
    const companyId = "rows" in employer ? (employer.rows[0] as { company_id?: string } | undefined)?.company_id : undefined;
    const [company, jobs]: Section[] = !("rows" in employer)
      ? [{ unavailable: true }, { unavailable: true }]
      : companyId
        ? await Promise.all([by("companies", "id", companyId, ["id"]), by("jobs", "company_id", companyId, ["id"])])
        : [{ rows: [] }, { rows: [] }];
    Object.assign(sections, { profile, employer_profile: employer, company, listings: jobs, notifications: notes, reports_you_sent: reports, settings });
  }

  const now = new Date();
  const body = shapeExport({ role: viewer.role, generatedAt: now, account: { id: viewer.id, email: viewer.email }, sections });
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      ...noStore,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName(viewer.role, now)}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
