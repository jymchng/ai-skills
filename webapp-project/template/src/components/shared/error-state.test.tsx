import * as React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ErrorState } from "@/components/shared/error-state";

const DEFAULT_DESCRIPTION = "Please try again. If the problem persists, contact support.";

describe("ErrorState", () => {
  it("announces a failure with the default copy", () => {
    render(<ErrorState />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong");
    expect(alert).toHaveTextContent(DEFAULT_DESCRIPTION);
  });

  it("prefers the caller's title and description", () => {
    render(<ErrorState title="Could not load invoices" description="The API timed out." />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Could not load invoices");
    expect(alert).toHaveTextContent("The API timed out.");
    expect(alert).not.toHaveTextContent("Something went wrong");
  });

  it("drops the description entirely when the caller passes null", () => {
    const { container } = render(<ErrorState description={null} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });

  it("shows no retry button unless a retry handler is supplied", () => {
    render(<ErrorState />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("calls the retry handler when the user asks to try again", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<ErrorState onRetry={onRetry} />);

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("labels the retry button with the caller's wording", () => {
    render(<ErrorState onRetry={vi.fn()} retryLabel="Reload data" />);

    expect(screen.getByRole("button", { name: "Reload data" })).toBeInTheDocument();
  });

  it("forwards extra props to the alert container", () => {
    render(<ErrorState data-testid="error-panel" className="mt-8" />);

    const alert = screen.getByTestId("error-panel");
    expect(alert).toHaveAttribute("role", "alert");
    expect(alert).toHaveClass("mt-8");
  });
});
