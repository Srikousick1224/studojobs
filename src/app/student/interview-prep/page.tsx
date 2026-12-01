import { connection } from "next/server";
import type { Metadata } from "next";
import { CalendarCheck } from "lucide-react";
import { AnswerPractice } from "@/components/features/AnswerPractice";
import { PrepChecklist } from "@/components/features/PrepChecklist";
import { EmptyState, PageHeader } from "@/components/ui/Misc";
import { getPrepData } from "@/lib/interview-prep/queries";

export const metadata: Metadata = { title: "Interview preparation" };

export default async function InterviewPrepPage() {
  await connection();
  const data = await getPrepData();
  if (!data) return null; // the layout already redirects anyone who is not a student
  return (
    <>
      <PageHeader title="Interview preparation" text="Get ready for your upcoming interviews and practise answers. Your notes are private: employers cannot see them." />
      <section aria-label="Upcoming interviews" className="space-y-4">
        <h2 className="text-xl font-bold">Your upcoming interviews</h2>
        {data.interviews.length === 0 ? (
          <EmptyState icon={CalendarCheck} title="No interviews scheduled" text="When an employer schedules an interview, a checklist for it appears here." />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">{data.interviews.map((i) => <PrepChecklist key={i.id} interview={i} canSave={data.canSave} />)}</div>
        )}
      </section>
      <AnswerPractice answers={data.answers} canSave={data.canSave} startTrack={data.interviews[0]?.track ?? "general"} />
    </>
  );
}
