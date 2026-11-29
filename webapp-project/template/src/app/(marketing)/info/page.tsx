import Link from "next/link";

import { LegalDocument } from "@/components/legal/legal-document";
import { buildMetadata } from "@/lib/seo";
import { siteConfig } from "@/lib/site-config";

export const metadata = buildMetadata({
  title: "About and support",
  description: `About ${siteConfig.appName}: what it is, who runs it and how to get help.`,
  path: "/info",
});

export default function InfoPage() {
  const { appName, description, operatorName, contactEmail } = siteConfig;
  return (
    <LegalDocument title={`About ${appName}`} showEffectiveDate={false}>
      <section className="flex flex-col gap-2">
        <h2>What it is</h2>
        <p>{description}</p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>Who runs it</h2>
        <p>
          {appName} is operated by {operatorName}.
        </p>
      </section>
      <section className="flex flex-col gap-2">
        <h2>Support</h2>
        <ul>
          <li>
            Email: <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
          </li>
          <li>
            <Link href="/contact">Contact form</Link>
          </li>
          <li>
            <Link href="/terms-of-service">Terms of Service</Link>
          </li>
          <li>
            <Link href="/privacy-policy">Privacy Policy</Link>
          </li>
        </ul>
      </section>
    </LegalDocument>
  );
}
