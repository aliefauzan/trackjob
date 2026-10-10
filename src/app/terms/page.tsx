import { LEGAL_CONTACT, LegalPage } from "@/components/legal";

export const metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>By signing in to TrackJob you agree to these terms.</p>

      <section>
        <h2>The service</h2>
        <p>TrackJob helps you discover jobs, prepare application materials, and track your applications. It is provided as is, without guarantees of availability, accuracy of job listings, or hiring outcomes.</p>
      </section>

      <section>
        <h2>Your responsibilities</h2>
        <ul>
          <li>Keep the information you submit to employers accurate and review AI-generated content before using it.</li>
          <li>Use automation features responsibly and in line with the terms of the job sites you connect.</li>
          <li>Do not misuse the service, attempt to access other users&apos; data, or disrupt its operation.</li>
        </ul>
      </section>

      <section>
        <h2>Your content</h2>
        <p>You keep ownership of the content you add. You allow TrackJob to process it only to provide the service, as described in the Privacy Policy.</p>
      </section>

      <section>
        <h2>Termination</h2>
        <p>You can stop using TrackJob and request deletion of your data at any time. Access may be suspended for accounts that misuse the service.</p>
      </section>

      <section>
        <h2>Changes and contact</h2>
        <p>These terms may be updated; the date above shows the latest version. Contact: <a className="underline" href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a>.</p>
      </section>
    </LegalPage>
  );
}
