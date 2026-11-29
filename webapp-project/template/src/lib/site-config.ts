/**
 * Single source of truth for everything the public pages say about the site.
 *
 * Edit this file (and `public/logo.svg`, `src/app/icon.svg`) before launch. The
 * legal text rendered from it is a DRAFT: set `legalReviewed` to `true` only
 * after qualified counsel has reviewed the terms and privacy policy against what
 * this product really does. While it is `false`, the legal pages show a notice.
 *
 * This module is pure data and has no server-only imports, so client components
 * (the footer) may import it.
 */

interface Subprocessor {
  readonly name: string;
  readonly purpose: string;
  readonly data: string;
}

export interface SiteConfig {
  readonly appName: string;
  readonly description: string;
  readonly operatorName: string;
  readonly contactEmail: string;
  /** ISO date (YYYY-MM-DD) the current terms and privacy policy take effect. */
  readonly effectiveDate: string;
  /** `false` renders a "draft, not yet reviewed" notice on the legal pages. */
  readonly legalReviewed: boolean;
  readonly locale: string;
  readonly logo: {
    /** Path under `public/`. SVG, or PNG at 512x512 or larger. */
    readonly src: string;
    readonly alt: string;
    /** Flip to `false` once the real logo replaces the placeholder monogram. */
    readonly isPlaceholder: boolean;
  };
  readonly subprocessors: readonly Subprocessor[];
}

export const siteConfig: SiteConfig = {
  appName: "Acme",
  description:
    "A production-shaped Next.js template with multi-tenant organisations, projects and billing built in.",
  operatorName: "Acme Inc.",
  contactEmail: "support@example.com",
  effectiveDate: "2026-01-01",
  legalReviewed: false,
  locale: "en_US",
  logo: {
    src: "/logo.svg",
    alt: "Acme logo",
    isPlaceholder: true,
  },
  subprocessors: [
    {
      name: "Stripe",
      purpose: "Payment processing and subscription billing",
      data: "Billing email, organisation reference and payment details (card data is entered on Stripe, not on our servers)",
    },
    {
      name: "Sentry",
      purpose: "Error and performance monitoring (only when a DSN is configured)",
      data: "Error reports, request metadata and technical identifiers",
    },
    {
      name: "OAuth sign-in providers you enable",
      purpose: "Optional social sign-in (for example Google or GitHub)",
      data: "Name, email address and profile identifier supplied by the provider",
    },
    {
      name: "Hosting and database provider",
      purpose: "Running the application and storing its data",
      data: "All data described in the privacy policy",
    },
  ],
};

/** The four routes the footer must always link to. */
export const FOOTER_LEGAL_LINKS = [
  { href: "/terms-of-service", label: "Terms of Service" },
  { href: "/privacy-policy", label: "Privacy Policy" },
  { href: "/info", label: "Info" },
  { href: "/contact", label: "Contact" },
] as const;
