import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProjectStatusBadge } from "./project-status-badge";

describe("ProjectStatusBadge", () => {
  it.each([
    ["active", "Active"],
    ["completed", "Completed"],
    ["archived", "Archived"],
  ] as const)("labels the %s status as %s", (status, label) => {
    render(<ProjectStatusBadge status={status} />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("applies the variant that belongs to the status", () => {
    const { container, rerender } = render(<ProjectStatusBadge status="active" />);
    expect(container.firstElementChild).toHaveAttribute("data-slot", "badge");

    rerender(<ProjectStatusBadge status="archived" />);
    expect(screen.getByText("Archived")).toBeInTheDocument();
  });

  it("merges a caller-supplied className", () => {
    const { container } = render(<ProjectStatusBadge status="completed" className="ml-2" />);

    expect(container.firstElementChild).toHaveClass("ml-2");
  });
});
