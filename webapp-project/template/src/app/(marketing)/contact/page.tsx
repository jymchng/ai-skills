import { ContactForm } from "@/components/contact/contact-form";
import { PageHeader } from "@/components/layout/page-header";
import { buildMetadata } from "@/lib/seo";
import { siteConfig } from "@/lib/site-config";

export const metadata = buildMetadata({
  title: "Contact",
  description: `Send a message to the ${siteConfig.appName} team.`,
  path: "/contact",
});

export default function ContactPage() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-12 sm:px-6">
      <PageHeader
        title="Contact us"
        description={`Send us a message, or write to ${siteConfig.contactEmail}.`}
      />
      <ContactForm />
    </div>
  );
}
