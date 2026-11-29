import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SiteFooter } from "@/components/layout/site-footer";

describe("SiteFooter", () => {
  it("links to the four public legal routes", () => {
    render(<SiteFooter />);

    const nav = screen.getByRole("navigation", { name: "Footer" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Terms of Service" })).toHaveAttribute(
      "href",
      "/terms-of-service",
    );
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute(
      "href",
      "/privacy-policy",
    );
    expect(screen.getByRole("link", { name: "Info" })).toHaveAttribute("href", "/info");
    expect(screen.getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
  });

  it("lets the links wrap instead of overflowing on narrow screens", () => {
    render(<SiteFooter />);

    expect(screen.getByRole("list")).toHaveClass("flex-wrap");
  });

  it("shows the logo from site config", () => {
    render(<SiteFooter />);

    expect(screen.getByRole("img", { name: "Acme logo" })).toHaveAttribute("src", "/logo.svg");
  });
});
