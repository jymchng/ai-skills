import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoadingState } from "@/components/shared/loading-state";

function countSkeletons(container: HTMLElement): number {
  return container.querySelectorAll('[data-slot="skeleton"]').length;
}

describe("LoadingState", () => {
  it("announces that content is loading", () => {
    render(<LoadingState />);

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading");
  });

  it("names the placeholder with the caller's label", () => {
    render(<LoadingState label="Loading projects" />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading projects");
  });

  it("renders three placeholder rows by default", () => {
    const { container } = render(<LoadingState />);

    // Each row is an avatar plus two text lines.
    expect(countSkeletons(container)).toBe(9);
  });

  it("renders the requested number of rows", () => {
    const { container } = render(<LoadingState rows={2} />);

    expect(countSkeletons(container)).toBe(6);
  });

  it("truncates a fractional row count", () => {
    const { container } = render(<LoadingState rows={2.9} />);

    expect(countSkeletons(container)).toBe(6);
  });

  it("never renders fewer than one row", () => {
    const { container: fromZero } = render(<LoadingState rows={0} />);
    expect(countSkeletons(fromZero)).toBe(3);

    const { container: fromNegative } = render(<LoadingState rows={-4} />);
    expect(countSkeletons(fromNegative)).toBe(3);
  });

  it("merges a caller className with its own layout classes", () => {
    render(<LoadingState className="mt-8" />);

    const status = screen.getByRole("status");
    expect(status).toHaveClass("mt-8");
    expect(status).toHaveClass("flex");
  });
});
