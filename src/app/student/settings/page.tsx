import { connection } from "next/server";
import type { Metadata } from "next";
import { SettingsPanel } from "@/components/settings/SettingsPanel";
import { PageHeader } from "@/components/ui/Misc";
import { getSettingsData } from "@/lib/settings/queries";
import { CollegeConsentCard } from "@/components/features/CollegeConsentCard";
import { collegeMessage } from "@/lib/college/core";
import { getMyConsent, listColleges } from "@/lib/college/queries";

export const metadata: Metadata = { title: "Student settings" };

export default async function StudentSettings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const [d, colleges, consent, sp] = await Promise.all([getSettingsData("student"), listColleges(), getMyConsent(), searchParams]);
  if (!d) return null; // the layout already redirects anyone who is not a student
  return (
    <>
      <PageHeader title="Settings" text="Manage your account, what we notify you about, your job preferences, privacy, security and how StudoJob looks." />
      <SettingsPanel role="student" {...d} />
      {colleges.ready && <CollegeConsentCard colleges={colleges.colleges} consent={consent} message={collegeMessage(sp.college)} />}
    </>
  );
}
