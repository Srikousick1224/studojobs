import { NextResponse } from "next/server";
import { z } from "zod";
import { getViewer } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { interviewIcs } from "@/lib/interop/core";

/** "Add to calendar": one interview as an .ics file. RLS decides: only the student and the employer of that interview can read it. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  const supabase = await createClient();
  const { data } = await supabase
    .from("interviews")
    .select("id, scheduled_at, duration_minutes, mode, meeting_link, location, status, applications(jobs(title, companies(name)))")
    .eq("id", id)
    .maybeSingle();
  if (!data || data.status !== "scheduled") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const app = (Array.isArray(data.applications) ? data.applications[0] : data.applications) as { jobs?: unknown } | null;
  const job = (Array.isArray(app?.jobs) ? app?.jobs[0] : app?.jobs) as { title?: string; companies?: { name?: string } | { name?: string }[] } | null;
  const company = Array.isArray(job?.companies) ? job?.companies[0] : job?.companies;
  const ics = interviewIcs(
    { id: data.id, scheduledAt: data.scheduled_at, durationMinutes: data.duration_minutes, mode: data.mode, meetingLink: data.meeting_link, location: data.location, title: job?.title ?? "Interview", company: company?.name ?? "" },
    process.env.NEXT_PUBLIC_SITE_URL ?? "https://studojob.example",
  );
  if (!ics) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="studojob-interview.ics"', "Cache-Control": "private, no-store" } });
}
