import * as React from "react";

import { siteConfig } from "@/lib/site-config";

interface LegalDocumentProps {
  title: string;
  /** Show the "effective date" line (terms and privacy only). */
  showEffectiveDate?: boolean;
  children: React.ReactNode;
}

/** Shared frame for the legal and info pages. Server Component. */
function LegalDocument({ title, showEffectiveDate = true, children }: LegalDocumentProps) {
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      {!siteConfig.legalReviewed && showEffectiveDate ? (
        <p
          role="note"
          className="mb-6 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground"
        >
          This document is a draft and has not yet been reviewed by legal counsel.
        </p>
      ) : null}
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {showEffectiveDate ? (
        <p className="mt-2 text-sm text-muted-foreground">Effective {siteConfig.effectiveDate}</p>
      ) : null}
      <div className="mt-8 flex flex-col gap-6 text-sm leading-relaxed [&_a]:underline [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1 [&_ul]:pl-5">
        {children}
      </div>
    </article>
  );
}

export { LegalDocument };
