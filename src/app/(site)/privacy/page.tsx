import type { Metadata } from "next";
import { LegalPage } from "@/components/layout/LegalPage";

export const metadata: Metadata = { title: "Privacy policy" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" intro="What we collect, why, and the control you have." draft>
      <h2>What we collect</h2>
      <ul>
        <li><strong>Account:</strong> your name, email address and role (student, employer).</li>
        <li><strong>Student profile:</strong> headline, education, skills, location and, later, the resume you choose to upload.</li>
        <li><strong>Activity:</strong> jobs you save, applications you send, and community posts or reports you make.</li>
        <li><strong>Your tools:</strong> searches you save, your résumé-builder draft and your interview practice notes. Only you can see them; employers cannot.</li>
        <li><strong>AI explanations (only if you turn them on):</strong> we send the listing&apos;s public text and skills plus your skill names, city and study year to Anthropic (Claude) to write a short explanation. Never your name, contact details or résumé. Each use is logged so you can see it in “Download my data”. You can turn it off at any time.</li>
        <li><strong>Listing views:</strong> for each listing we count views per day as a single number. We do not record who viewed it.</li>
        <li><strong>On your device:</strong> your appearance settings are kept in your browser and are not sent to us.</li>
      </ul>
      <h2>Who can see it</h2>
      <ul>
        <li>Your profile and resume are visible to an employer <strong>only after you apply to that employer’s listing</strong>.</li>
        <li>Community posts are public. Your name and role appear on them.</li>
        <li>Platform administrators can see data they need to review reports and verify employers.</li>
      </ul>
      <h2>How it is protected</h2>
      <p>Data is stored with Supabase. Access rules are enforced inside the database, so one user cannot read another user’s private rows. Resumes are kept in private storage and shared through short-lived links. No system is perfectly secure, and we will tell affected users if a serious incident happens.</p>
      <h2>Your choices</h2>
      <p>You can edit your profile at any time. In Settings, under Security, you can download a copy of your data.</p>
      <p>A student can also delete their own account there. That removes your profile, resumes (the files too), applications, saved jobs, saved searches, résumé drafts, interview notes, notifications and community posts. An employer asks us to delete a company account through the <a href="/contact">contact page</a>, because a company’s listings are linked to students’ applications.</p>
      <p>After a deletion we keep only a count of deleted accounts (the date and the type of account, with no name or email address). Backups made before a deletion can keep a copy until they expire.</p>
      <h2>Cookies</h2>
      <p>We use one sign-in cookie that keeps you logged in. We do not use advertising cookies.</p>
    </LegalPage>
  );
}
