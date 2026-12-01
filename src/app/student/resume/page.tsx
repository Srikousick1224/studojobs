import { connection } from "next/server";
import type { Metadata } from "next";
import { ResumeBuilder } from "@/components/features/ResumeBuilder";
import { PageHeader } from "@/components/ui/Misc";
import { getResumeBuilderData } from "@/lib/resume-builder/queries";
import { cachedSkillNames } from "@/lib/cache/public-data";

export const metadata: Metadata = { title: "Résumé builder" };

export default async function ResumeBuilderPage() {
  await connection();
  const [data, knownSkills] = await Promise.all([getResumeBuilderData(), cachedSkillNames()]);
  if (!data) return null; // the layout already redirects anyone who is not a student
  return (
    <>
      <PageHeader
        title="Résumé builder"
        text={data.source === "profile" ? "We started this draft from your profile. Edit it, check it, then print or save it as a PDF and upload it on your Profile." : "Your saved draft. Print or save it as a PDF, then upload the PDF on your Profile."}
      />
      <ResumeBuilder initial={data.draft} canSave={data.canSave} knownSkills={knownSkills} />
    </>
  );
}
