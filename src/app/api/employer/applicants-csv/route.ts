import { NextResponse } from "next/server";
import { getViewer } from "@/lib/auth/dal";
import { listEmployerApplications } from "@/lib/stage-e/queries";
import { STATUS_LABEL, type ApplicationStatus } from "@/lib/stage-e/status";
import { applicantsCsv, csvFileName } from "@/lib/interop/core";
import { sharedRateLimit } from "@/lib/security/shared-rate-limit";

/** Applicants as CSV (Excel, Google Sheets, any ATS import). The same rows and fields the Applicants page shows; RLS limits them to own roles. */
export async function GET() {
  const viewer = await getViewer();
  if (!viewer || viewer.role !== "employer" || viewer.isSuspended) return NextResponse.json({ error: "Employers only" }, { status: 401 });
  const limit = await sharedRateLimit("applicants-csv", 20, 60 * 60 * 1000, viewer.id);
  if (!limit.ok) return NextResponse.json({ error: "Too many downloads. Try again later." }, { status: 429 });
  const { rows, error } = await listEmployerApplications(2000);
  if (error) return NextResponse.json({ error }, { status: 503 });
  const csv = applicantsCsv(rows, (s) => STATUS_LABEL[s as ApplicationStatus] ?? s);
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${csvFileName(new Date())}"`, "Cache-Control": "private, no-store" } });
}
