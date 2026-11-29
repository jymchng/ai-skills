import Link from "next/link";

import { siteConfig } from "@/lib/site-config";

/** Logo + app name, linking home. Reads the logo path from `siteConfig.logo`. */
function Logo({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={`flex items-center gap-2 font-semibold tracking-tight ${className ?? ""}`}
    >
      {/* A plain <img>: the logo is a small static SVG, so next/image adds nothing. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={siteConfig.logo.src}
        alt={siteConfig.logo.alt}
        width={32}
        height={32}
        className="size-8 rounded-lg"
      />
      {siteConfig.appName}
    </Link>
  );
}

export { Logo };
