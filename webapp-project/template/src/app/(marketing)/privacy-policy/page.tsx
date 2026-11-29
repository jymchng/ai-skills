import Link from "next/link";

import { LegalDocument } from "@/components/legal/legal-document";
import { buildMetadata } from "@/lib/seo";
import { siteConfig } from "@/lib/site-config";

export const metadata = buildMetadata({
  title: "Privacy Policy",
  description: `What personal data ${siteConfig.appName} collects, why, and who processes it.`,
  path: "/privacy-policy",
});

/**
 * DRAFT text describing what this template actually does. When the app adds
 * analytics, email, uploads or other processors, update this page and
 * `siteConfig.subprocessors`, then have counsel review it.
 */
export default function PrivacyPolicyPage() {
  const { appName, operatorName, contactEmail, subprocessors } = siteConfig;
  return (
    <LegalDocument title="Privacy Policy">
      <section className="flex flex-col gap-2">
        <h2>1. Who is responsible</h2>
        <p>
          {operatorName} operates {appName} and decides how the personal data described here is
          used. Contact: <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>2. What we collect</h2>
        <ul>
          <li>
            Account data: name, email address and a password hash if you register with email, or the
            profile details your chosen sign-in provider shares with us if you use social sign-in.
          </li>
          <li>
            Session data: a session cookie that keeps you signed in, together with the IP address
            and browser details recorded for that session.
          </li>
          <li>
            Organisation data: organisation names, memberships, roles and the projects you create.
          </li>
          <li>
            Billing data: if you subscribe, Stripe handles your payment details; we keep the Stripe
            customer and subscription references and your plan status.
          </li>
          <li>
            Contact messages: the name, email address and message you submit through the contact
            form.
          </li>
          <li>
            Technical data: if error monitoring is enabled, error reports and request metadata sent
            to Sentry.
          </li>
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h2>3. Cookies and local storage</h2>
        <p>
          We use a session cookie that is needed to sign you in, and your browser&apos;s local
          storage to remember your light or dark theme preference. We do not set advertising
          cookies.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>4. Why we use it</h2>
        <p>
          To provide and secure the service, authenticate you, process payments, answer your
          messages and diagnose errors.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>5. Who processes it</h2>
        <ul>
          {subprocessors.map((processor) => (
            <li key={processor.name}>
              <strong>{processor.name}</strong>: {processor.purpose}. Data: {processor.data}.
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h2>6. Retention and your requests</h2>
        <p>
          We keep data while your account is active and as needed for billing records and security.
          To ask for access, correction or deletion of your data, email{" "}
          <a href={`mailto:${contactEmail}`}>{contactEmail}</a>; requests are handled by a person,
          not through a self-service tool.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>7. Changes</h2>
        <p>
          We will update the effective date when this policy changes. See also the{" "}
          <Link href="/terms-of-service">Terms of Service</Link>.
        </p>
      </section>
    </LegalDocument>
  );
}
