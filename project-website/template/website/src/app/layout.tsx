import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { SITE } from "@/site.config";
import { Providers } from "@/components/providers";
import { SiteHeader } from "@/components/site/site-header";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: `${SITE.name} — ${SITE.tagline}`,
    template: `%s · ${SITE.name}`,
  },
  description: SITE.description,
  authors: [{ name: `${SITE.name} contributors` }],
  openGraph: {
    title: `${SITE.name} — ${SITE.tagline}`,
    description: SITE.description,
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} bg-background text-foreground antialiased`}
      >
        <Providers>
          <div className="flex min-h-screen flex-col">
            <SiteHeader />
            <main className="flex-1">{children}</main>
            <footer className="border-border mt-auto border-t py-6">
              <div className="text-muted-foreground mx-auto max-w-7xl px-4 text-sm sm:px-6">
                <p>
                  {SITE.name} — {SITE.tagline}. The documentation is served straight
                  from the repository{" "}
                  <code className="bg-muted rounded px-1 py-0.5 text-xs">
                    {SITE.docsDir}/
                  </code>{" "}
                  markdown; AI agents can consume it via the{" "}
                  <a className="underline underline-offset-4" href="/api/mcp">
                    /api/mcp
                  </a>{" "}
                  MCP endpoint
                  {SITE.repoUrl && (
                    <>
                      {" "}
                      ·{" "}
                      <a className="underline underline-offset-4" href={SITE.repoUrl}>
                        source
                      </a>
                    </>
                  )}
                  .
                </p>
              </div>
            </footer>
          </div>
        </Providers>
      </body>
    </html>
  );
}
