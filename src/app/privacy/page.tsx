import { LEGAL_CONTACT, LegalPage } from "@/components/legal";

export const metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>TrackJob is a personal job-search workspace. This policy explains what data TrackJob collects when you sign in and how it is used.</p>

      <section>
        <h2>Data we collect</h2>
        <ul>
          <li><strong>Google account basics</strong>: your name, email address, and profile picture, received when you sign in with Google. TrackJob does not request access to your Gmail, Drive, Calendar, or contacts.</li>
          <li><strong>Content you add</strong>: your CV, profile details, saved answers, job preferences, settings, and application notes.</li>
          <li><strong>Job data</strong>: job listings collected for you, match scores, generated documents, and application history.</li>
          <li><strong>Credentials you choose to store</strong>: AI provider API keys entered in Settings are encrypted before storage.</li>
        </ul>
      </section>

      <section>
        <h2>How we use it</h2>
        <ul>
          <li>To sign you in and keep your workspace private to your account.</li>
          <li>To find, score, and organise jobs, and to draft tailored CVs, cover letters, and answers.</li>
          <li>Relevant text (such as your CV and a job description) is sent to the AI provider configured for your workspace to generate those results.</li>
        </ul>
        <p className="mt-2">TrackJob does not sell your data or use it for advertising.</p>
      </section>

      <section>
        <h2>Storage and access</h2>
        <p>Account and workspace data is stored in Supabase (PostgreSQL) with row-level access rules so each account can only read its own records. Generated files are stored on the TrackJob server in a folder tied to your account.</p>
      </section>

      <section>
        <h2>Your choices</h2>
        <p>You can edit or delete content in the app at any time. To delete your account and all associated data, email <a className="underline" href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a> from the address you sign in with.</p>
      </section>

      <section>
        <h2>Google user data</h2>
        <p>TrackJob&apos;s use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.</p>
      </section>

      <section>
        <h2>Contact</h2>
        <p>Questions about this policy: <a className="underline" href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a>.</p>
      </section>
    </LegalPage>
  );
}
