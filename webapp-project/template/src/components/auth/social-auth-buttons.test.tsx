import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  SocialAuthButtons,
  type SocialProviderOption,
} from "@/components/auth/social-auth-buttons";

const mocks = vi.hoisted(() => ({
  signInSocial: vi.fn(),
}));

vi.mock("@/server/auth/client", () => ({
  authClient: { signIn: { social: mocks.signInSocial } },
}));

const PROVIDERS: readonly SocialProviderOption[] = [
  { id: "github", label: "GitHub" },
  { id: "google", label: "Google" },
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolveFn) => {
    resolve = resolveFn;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mocks.signInSocial.mockReset();
});

describe("SocialAuthButtons", () => {
  it("renders one button per configured provider", () => {
    render(<SocialAuthButtons providers={PROVIDERS} />);

    const github = screen.getByRole("button", { name: "Continue with GitHub" });
    const google = screen.getByRole("button", { name: "Continue with Google" });
    expect(github).toHaveAttribute("type", "button");
    expect(google).toHaveAttribute("type", "button");
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  it("shows guidance instead of buttons when no provider is configured", () => {
    render(<SocialAuthButtons providers={[]} />);

    expect(screen.getByText(/no social providers are configured/i)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("starts the provider flow with the default callback URL", async () => {
    const user = userEvent.setup();
    mocks.signInSocial.mockResolvedValue({ data: null, error: null });

    render(<SocialAuthButtons providers={PROVIDERS} />);
    await user.click(screen.getByRole("button", { name: "Continue with GitHub" }));

    expect(mocks.signInSocial).toHaveBeenCalledTimes(1);
    expect(mocks.signInSocial).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: "/",
    });
  });

  it("forwards redirectTo as the callback URL", async () => {
    const user = userEvent.setup();
    mocks.signInSocial.mockResolvedValue({ data: null, error: null });

    render(<SocialAuthButtons providers={PROVIDERS} redirectTo="/settings" />);
    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(mocks.signInSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/settings",
    });
  });

  it("surfaces the provider error message and re-enables the buttons", async () => {
    const user = userEvent.setup();
    mocks.signInSocial.mockResolvedValue({
      data: null,
      error: { message: "Provider is not enabled" },
    });

    render(<SocialAuthButtons providers={PROVIDERS} />);
    await user.click(screen.getByRole("button", { name: "Continue with GitHub" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Provider is not enabled");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Continue with GitHub" })).toBeEnabled();
    });
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  });

  it("falls back to a provider-specific message when the error has none", async () => {
    const user = userEvent.setup();
    mocks.signInSocial.mockResolvedValue({ data: null, error: {} });

    render(<SocialAuthButtons providers={PROVIDERS} />);
    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not continue with Google.");
  });

  it("reports a thrown Error through the alert", async () => {
    const user = userEvent.setup();
    mocks.signInSocial.mockRejectedValue(new Error("Popup blocked"));

    render(<SocialAuthButtons providers={PROVIDERS} />);
    await user.click(screen.getByRole("button", { name: "Continue with GitHub" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Popup blocked");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Continue with GitHub" })).toBeEnabled();
    });
  });

  it("falls back to a provider-specific message for a non-Error rejection", async () => {
    const user = userEvent.setup();
    mocks.signInSocial.mockRejectedValue("nope");

    render(<SocialAuthButtons providers={PROVIDERS} />);
    await user.click(screen.getByRole("button", { name: "Continue with GitHub" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not continue with GitHub.");
  });

  it("marks the clicked provider as busy and blocks the other ones while pending", async () => {
    const user = userEvent.setup();
    const pending = deferred<{ data: null; error: { message: string } }>();
    mocks.signInSocial.mockReturnValue(pending.promise);

    render(<SocialAuthButtons providers={PROVIDERS} />);
    await user.click(screen.getByRole("button", { name: "Continue with GitHub" }));

    const github = screen.getByRole("button", { name: "Continue with GitHub" });
    const google = screen.getByRole("button", { name: "Continue with Google" });
    await waitFor(() => {
      expect(github).toBeDisabled();
    });
    expect(github).toHaveAttribute("aria-busy", "true");
    expect(google).toBeDisabled();
    expect(google).not.toHaveAttribute("aria-busy");

    await user.click(google);
    expect(mocks.signInSocial).toHaveBeenCalledTimes(1);

    pending.resolve({ data: null, error: { message: "Denied" } });
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Denied");
    });
  });

  it("clears a previous error when a new provider flow starts", async () => {
    const user = userEvent.setup();
    mocks.signInSocial.mockResolvedValue({ data: null, error: { message: "Provider is broken" } });

    render(<SocialAuthButtons providers={PROVIDERS} />);
    await user.click(screen.getByRole("button", { name: "Continue with GitHub" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Provider is broken");

    const pending = deferred<{ data: null; error: { message: string } }>();
    mocks.signInSocial.mockReturnValue(pending.promise);
    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    pending.resolve({ data: null, error: { message: "Second attempt failed" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Second attempt failed");
  });

  it("renders every provider that ships a dedicated brand mark", () => {
    const branded: readonly SocialProviderOption[] = [
      { id: "github", label: "GitHub" },
      { id: "google", label: "Google" },
      { id: "apple", label: "Apple" },
      { id: "discord", label: "Discord" },
      { id: "gitlab", label: "GitLab" },
    ];

    render(<SocialAuthButtons providers={branded} />);

    expect(screen.getAllByRole("button")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Continue with GitLab" })).toBeInTheDocument();
  });

  it("still renders a button for a provider without a dedicated brand mark", async () => {
    const user = userEvent.setup();
    mocks.signInSocial.mockResolvedValue({ data: null, error: null });

    render(<SocialAuthButtons providers={[{ id: "acme-sso", label: "Acme SSO" }]} />);
    await user.click(screen.getByRole("button", { name: "Continue with Acme SSO" }));

    expect(mocks.signInSocial).toHaveBeenCalledWith({
      provider: "acme-sso",
      callbackURL: "/",
    });
  });

  it("renders a decorative mark for every built-in provider", () => {
    render(
      <SocialAuthButtons
        providers={[
          { id: "apple", label: "Apple" },
          { id: "discord", label: "Discord" },
          { id: "gitlab", label: "GitLab" },
        ]}
      />,
    );

    for (const label of ["Apple", "Discord", "GitLab"]) {
      const button = screen.getByRole("button", { name: `Continue with ${label}` });
      const mark = button.querySelector("svg");
      expect(mark).not.toBeNull();
      expect(mark).toHaveAttribute("aria-hidden", "true");
    }
  });
});
