import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageHeader } from "@/components/layout/page-header";

describe("PageHeader", () => {
  it("renders the title as the page heading", () => {
    render(<PageHeader title="Projects" />);

    expect(screen.getByRole("heading", { level: 1, name: "Projects" })).toBeInTheDocument();
  });

  it("renders an optional description under the title", () => {
    render(<PageHeader title="Projects" description="Everything your team is working on." />);

    expect(screen.getByText("Everything your team is working on.")).toBeInTheDocument();
  });

  it("omits the description paragraph when none is given", () => {
    const { container } = render(<PageHeader title="Projects" />);

    expect(container.querySelectorAll("p")).toHaveLength(0);
  });

  it("renders the actions slot next to the title", () => {
    const { container } = render(
      <PageHeader title="Projects" actions={<button type="button">New project</button>} />,
    );

    expect(screen.getByRole("button", { name: "New project" })).toBeInTheDocument();
    expect(container.querySelector("header > div.shrink-0")).not.toBeNull();
  });

  it("renders children below the title block", () => {
    render(
      <PageHeader title="Projects">
        <nav aria-label="Project tabs">All</nav>
      </PageHeader>,
    );

    expect(screen.getByRole("navigation", { name: "Project tabs" })).toBeInTheDocument();
  });

  it("merges its own classes with the caller's className", () => {
    render(<PageHeader title="Projects" className="border-none" data-testid="header" />);

    const header = screen.getByTestId("header");
    expect(header).toHaveClass("border-none");
    expect(header).toHaveClass("flex");
  });
});
