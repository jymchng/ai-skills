import Link from "next/link";

import { FOOTER_LEGAL_LINKS, siteConfig } from "@/lib/site-config";

/**
 * Public-site footer. Mounted on the landing, legal/info/contact and auth pages,
 * never inside the authenticated dashboard shell. Links wrap so a narrow screen
 * never scrolls horizontally.
 */
function SiteFooter() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={siteConfig.logo.src}
            alt={siteConfig.logo.alt}
            width={20}
            height={20}
            className="size-5 rounded"
          />
          <p>
            © {new Date().getFullYear()} {siteConfig.operatorName}
          </p>
        </div>
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {FOOTER_LEGAL_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="hover:text-foreground">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}

export { SiteFooter };
