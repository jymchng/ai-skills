import type { MetadataRoute } from "next";

import { env } from "@/lib/env";

/** Public, indexable pages only. Add new marketing routes here. */
const PUBLIC_PATHS = ["/", "/terms-of-service", "/privacy-policy", "/info", "/contact"] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PATHS.map((path) => ({
    url: new URL(path, env.NEXT_PUBLIC_APP_URL).toString(),
    changeFrequency: "monthly" as const,
    priority: path === "/" ? 1 : 0.5,
  }));
}
