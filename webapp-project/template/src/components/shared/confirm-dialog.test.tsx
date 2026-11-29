import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";

interface RenderOptions {
  open?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void | Promise<void>;
  onOpenChange?: (open: boolean) => void;
}

function renderDialog({
  open = true,
  confirmLabel,
  cancelLabel,
  onConfirm = vi.fn(),
  onOpenChange = vi.fn(),
}: RenderOptions = {}) {
  render(
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Delete project"
      description="Every task in this project will be removed."
      onConfirm={onConfirm}
      {...(confirmLabel !== undefined ? { confirmLabel } : {})}
      {...(cancelLabel !== undefined ? { cancelLabel } : {})}
    />,
  );

  return { onConfirm, onOpenChange };
}

describe("ConfirmDialog", () => {
  it("shows the title and description that explain the action", () => {
    renderDialog();

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Delete project" })).toBeInTheDocument();
    expect(screen.getByText("Every task in this project will be removed.")).toBeInTheDocument();
  });

  it("renders nothing while it is closed", () => {
    renderDialog({ open: false });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Delete project")).not.toBeInTheDocument();
  });

  it("runs the confirm handler and then closes the dialog", async () => {
    const user = userEvent.setup();
    const { onConfirm, onOpenChange } = renderDialog();

    await user.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });

  it("blocks repeat submissions while the handler is still running", async () => {
    const user = userEvent.setup();
    let release: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const onConfirm = vi.fn(() => pending);
    const { onOpenChange } = renderDialog({ onConfirm });

    await user.click(screen.getByRole("button", { name: "Confirm" }));

    // The pending state is visible and both buttons are locked while the
    // promise is unresolved, so a second click cannot fire the handler again.
    const working = await screen.findByRole("button", { name: "Working\u2026" });
    expect(working).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(onOpenChange).not.toHaveBeenCalled();

    release();

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("closes without confirming when the user cancels", async () => {
    const user = userEvent.setup();
    const { onConfirm, onOpenChange } = renderDialog();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("uses the caller's button labels instead of the defaults", () => {
    renderDialog({ confirmLabel: "Archive", cancelLabel: "Keep it" });

    expect(screen.getByRole("button", { name: "Archive" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep it" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm" })).not.toBeInTheDocument();
  });
});
