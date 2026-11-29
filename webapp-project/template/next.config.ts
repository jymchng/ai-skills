import type { NextConfig } from "next";

// Static import, not a dynamic one: `next build` transpiles this file to CommonJS
// and `require()`s it, so a top-level `await` fails there with
// ERR_REQUIRE_ASYNC_MODULE before a single page compiles. The analyzer stays
// inert unless ANALYZE=true because `enabled` gates the plugin itself, so this
// costs a conditional and nothing else.
import bundleAnalyzer from "@next/bundle-analyzer";

/**
 * Security headers are set here rather than only in the proxy so that static
 * assets served by Next also carry them. Keep CSP in one place; the report-only
 * variant exists so a new third-party script cannot break production silently.
 */
const isDev = process.env.NODE_ENV !== "production";

const contentSecurityPolicy = [
  "default-src 'self'",
  // Next injects inline bootstrap scripts; 'unsafe-inline' is required unless
  // nonces are wired through the proxy (see references/security.md).
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.stripe.com" + (isDev ? " ws: wss:" : ""),
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
  // Native/driver packages must not be bundled by the server compiler.
  serverExternalPackages: ["postgres", "stripe"],
  typedRoutes: true,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  // Next types `headers` as `() => Promise<Header[]>`, so it has to be async
  // even though the table is static and nothing is awaited.
  // eslint-disable-next-line @typescript-eslint/require-await
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

const withBundleAnalyzer = bundleAnalyzer({ enabled: process.env.ANALYZE === "true" });

export default withBundleAnalyzer(nextConfig);
