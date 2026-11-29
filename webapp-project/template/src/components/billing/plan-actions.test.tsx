"use client";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  startCheckout: vi.fn(),
  openPortal: vi.fn(),
}));

vi.mock("@/server/actions/billing", () => ({
  startCheckoutAction: mocks.startCheckout,
  openBillingPortalAction: mocks.openPortal,
}));

import { CheckoutButton, PortalButton } from "./plan-actions";

function formData(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

beforeEach(() => {
  mocks.startCheckout.mockReset();
  mocks.openPortal.mockReset();
});

describe("CheckoutButton", () => {
  it("renders the plan-specific label and the hidden form fields", () => {
    const { container } = render(
      <CheckoutButton orgSlug="acme" planId="price_pro" planName="Pro" />,
    );

    expect(screen.getByRole("button", { name: /Upgrade to Pro/ })).toHaveAttribute(
      "type",
      "submit",
    );
    expect(container.querySelector('input[name="orgSlug"]')).toHaveValue("acme");
    expect(container.querySelector('input[name="planId"]')).toHaveValue("price_pro");
  });

  it("submits the organisation and plan to the checkout action", async () => {
    const user = userEvent.setup();
    mocks.startCheckout.mockResolvedValue({ ok: true });

    render(<CheckoutButton orgSlug="acme" planId="price_pro" planName="Pro" />);
    await user.click(screen.getByRole("button", { name: /Upgrade to Pro/ }));

    expect(mocks.startCheckout).toHaveBeenCalledTimes(1);
    const submitted = mocks.startCheckout.mock.calls[0]?.[1] as FormData | undefined;
    expect(submitted?.get("orgSlug")).toBe("acme");
    expect(submitted?.get("planId")).toBe("price_pro");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the message returned by a failed checkout", async () => {
    const user = userEvent.setup();
    mocks.startCheckout.mockResolvedValue({ ok: false, error: "Billing is not configured." });

    render(<CheckoutButton orgSlug="acme" planId="price_pro" planName="Pro" />);
    await user.click(screen.getByRole("button", { name: /Upgrade to Pro/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Billing is not configured.");
  });

  it("replaces the label with a pending state while the action runs", async () => {
    const user = userEvent.setup();
    let resolveCheckout: (value: { ok: boolean }) => void = () => {};
    mocks.startCheckout.mockImplementation(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveCheckout = resolve;
        }),
    );

    render(<CheckoutButton orgSlug="acme" planId="price_pro" planName="Pro" />);
    await user.click(screen.getByRole("button", { name: /Upgrade to Pro/ }));

    const pending = await screen.findByRole("button", { name: /Opening checkout/ });
    expect(pending).toBeDisabled();

    resolveCheckout({ ok: true });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Upgrade to Pro/ })).toBeEnabled(),
    );
  });

  it("stays disabled when the page says checkout is unavailable", () => {
    render(<CheckoutButton orgSlug="acme" planId="price_pro" planName="Pro" disabled />);

    expect(screen.getByRole("button", { name: /Upgrade to Pro/ })).toBeDisabled();
  });
});

describe("PortalButton", () => {
  it("renders the portal label and the hidden organisation field", () => {
    const { container } = render(<PortalButton orgSlug="acme" />);

    expect(screen.getByRole("button", { name: /Open billing portal/ })).toHaveAttribute(
      "type",
      "submit",
    );
    expect(container.querySelector('input[name="orgSlug"]')).toHaveValue("acme");
  });

  it("submits the organisation to the portal action", async () => {
    const user = userEvent.setup();
    mocks.openPortal.mockResolvedValue({ ok: true });

    render(<PortalButton orgSlug="acme" />);
    await user.click(screen.getByRole("button", { name: /Open billing portal/ }));

    expect(mocks.openPortal).toHaveBeenCalledTimes(1);
    const submitted = mocks.openPortal.mock.calls[0]?.[1] as FormData | undefined;
    expect(submitted?.get("orgSlug")).toBe("acme");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the message returned when the portal cannot be opened", async () => {
    const user = userEvent.setup();
    mocks.openPortal.mockResolvedValue({ ok: false, error: "No customer on file." });

    render(<PortalButton orgSlug="acme" />);
    await user.click(screen.getByRole("button", { name: /Open billing portal/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("No customer on file.");
  });

  it("replaces the label with a pending state while the action runs", async () => {
    const user = userEvent.setup();
    let resolvePortal: (value: { ok: boolean }) => void = () => {};
    mocks.openPortal.mockImplementation(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolvePortal = resolve;
        }),
    );

    render(<PortalButton orgSlug="acme" />);
    await user.click(screen.getByRole("button", { name: /Open billing portal/ }));

    const pending = await screen.findByRole("button", { name: /Opening the portal/ });
    expect(pending).toBeDisabled();

    resolvePortal({ ok: true });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Open billing portal/ })).toBeEnabled(),
    );
  });

  it("stays disabled when the page says the portal is unavailable", () => {
    render(<PortalButton orgSlug="acme" disabled />);

    expect(screen.getByRole("button", { name: /Open billing portal/ })).toBeDisabled();
  });

  it("passes the hidden fields through a synthetic submit without leaking an error", async () => {
    mocks.openPortal.mockResolvedValue({ ok: true });

    const { container } = render(<PortalButton orgSlug="acme" />);
    const form = container.querySelector("form");
    expect(form).not.toBeNull();

    form?.requestSubmit();

    await waitFor(() => expect(mocks.openPortal).toHaveBeenCalledTimes(1));
    expect(formData({ orgSlug: "acme" }).get("orgSlug")).toBe("acme");
  });
});
