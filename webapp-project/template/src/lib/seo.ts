import type { Metadata } from "next";

import { env } from "@/lib/env";
import { siteConfig } from "@/lib/site-config";

/** Default share image: the `src/app/opengraph-image.tsx` route. */
const DEFAULT_OG_IMAGE = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
} as const;

interface BuildMetadataInput {
  /** Short page title; the root layout's template appends the app name. */
  title: string;
  description: string;
  /** Path starting with `/`, used for the canonical and `og:url`. */
  path: string;
  /** Auth and other private pages: keeps them out of search indexes. */
  noIndex?: boolean;
}

/**
 * The only way a public page should produce metadata, so no page can forget a
 * field: title, description, canonical, a full Open Graph block (with image)
 * and a Twitter card. URLs are made absolute against `NEXT_PUBLIC_APP_URL`.
 */
export function buildMetadata({
  title,
  description,
  path,
  noIndex = false,
}: BuildMetadataInput): Metadata {
  const base = new URL(env.NEXT_PUBLIC_APP_URL);
  const url = new URL(path, base).toString();
  const fullTitle = `${title} · ${siteConfig.appName}`;
  const imageUrl = new URL(DEFAULT_OG_IMAGE.url, base).toString();
  const alt = `${siteConfig.appName} — ${title}`;

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: fullTitle,
      description,
      url,
      siteName: siteConfig.appName,
      type: "website",
      locale: siteConfig.locale,
      images: [
        { url: imageUrl, width: DEFAULT_OG_IMAGE.width, height: DEFAULT_OG_IMAGE.height, alt },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [imageUrl],
    },
    ...(noIndex ? { robots: { index: false, follow: false } } : {}),
  };
}
