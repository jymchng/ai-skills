import Link from "next/link";

import { LegalDocument } from "@/components/legal/legal-document";
import { buildMetadata } from "@/lib/seo";
import { siteConfig } from "@/lib/site-config";

export const metadata = buildMetadata({
  title: "Terms of Service",
  description: `The terms that apply when you use ${siteConfig.appName}.`,
  path: "/terms-of-service",
});

/** DRAFT text. Tailor to the product and have counsel review (see references/legal-and-seo.md). */
export default function TermsOfServicePage() {
  const { appName, operatorName, contactEmail } = siteConfig;
  return (
    <LegalDocument title="Terms of Service">
      <section className="flex flex-col gap-2">
        <h2>1. Who we are</h2>
        <p>
          {appName} is operated by {operatorName} (&quot;we&quot;, &quot;us&quot;). By creating an
          account or using the service you agree to these terms.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>2. Accounts and organisations</h2>
        <p>
          You are responsible for your account, for keeping your sign-in credentials secure, and for
          the people you invite to your organisation. Tell us promptly if you suspect unauthorised
          access.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>3. Acceptable use</h2>
        <p>
          Do not use the service to break the law, infringe others&apos; rights, attempt to access
          other organisations&apos; data, disrupt the service, or send abusive or automated
          submissions.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>4. Subscriptions and payment</h2>
        <p>
          Paid plans are billed through Stripe. Prices, billing periods and plan features are shown
          at checkout. Cancellation and refund terms are those stated at checkout and in your
          billing settings.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>5. Your content</h2>
        <p>
          You keep ownership of the content you add. You give us the permission needed to host and
          process it in order to operate the service for you.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>6. Availability and changes</h2>
        <p>
          The service is provided &quot;as is&quot; without a guarantee of uninterrupted
          availability. We may change or discontinue features, and we will update the effective date
          above when these terms change.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>7. Liability</h2>
        <p>
          To the extent permitted by law, our liability is limited as described in the agreement
          between you and {operatorName}. Nothing here limits liability that cannot be limited by
          law.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>8. Contact</h2>
        <p>
          Questions about these terms: <a href={`mailto:${contactEmail}`}>{contactEmail}</a> or the{" "}
          <Link href="/contact">contact page</Link>. See also the{" "}
          <Link href="/privacy-policy">Privacy Policy</Link>.
        </p>
      </section>
    </LegalDocument>
  );
}
