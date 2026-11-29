import { ImageResponse } from "next/og";

import { siteConfig } from "@/lib/site-config";

export const OG_SIZE = { width: 1200, height: 630 } as const;

/**
 * Renders the default share image. It draws the same monogram as
 * `public/logo.svg` (first letter of the app name on an indigo tile); when you
 * replace the logo, update the tile here too.
 */
export function renderOgImage(): ImageResponse {
  const initial = siteConfig.appName.slice(0, 1).toUpperCase();
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#0b0f19",
        color: "#ffffff",
      }}
    >
      <div
        style={{
          width: 220,
          height: 220,
          marginRight: 48,
          borderRadius: 48,
          background: "#4f46e5",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 150,
          fontWeight: 700,
        }}
      >
        {initial}
      </div>
      <div style={{ display: "flex", flexDirection: "column", maxWidth: 640 }}>
        <div style={{ fontSize: 84, fontWeight: 700 }}>{siteConfig.appName}</div>
        <div style={{ fontSize: 32, color: "#a1a1aa", marginTop: 16 }}>
          {siteConfig.description}
        </div>
      </div>
    </div>,
    { ...OG_SIZE },
  );
}
