import { describe, expect, it } from "vitest";

import { FOOTER_LEGAL_LINKS, siteConfig } from "@/lib/site-config";

describe("siteConfig", () => {
  it("has the fields the legal pages render", () => {
    expect(siteConfig.appName).toBeTruthy();
    expect(siteConfig.operatorName).toBeTruthy();
    expect(siteConfig.contactEmail).toMatch(/^[^@\s]+@[^@\s]+$/);
    expect(siteConfig.effectiveDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof siteConfig.legalReviewed).toBe("boolean");
    expect(siteConfig.subprocessors.length).toBeGreaterThan(0);
  });

  it("describes the logo, with an explicit placeholder flag", () => {
    expect(siteConfig.logo.src).toMatch(/^\/.+\.(svg|png)$/);
    expect(siteConfig.logo.alt).toBeTruthy();
    expect(typeof siteConfig.logo.isPlaceholder).toBe("boolean");
  });

  it("lists exactly the four footer routes", () => {
    expect(FOOTER_LEGAL_LINKS.map((l) => l.href)).toEqual([
      "/terms-of-service",
      "/privacy-policy",
      "/info",
      "/contact",
    ]);
  });
});
