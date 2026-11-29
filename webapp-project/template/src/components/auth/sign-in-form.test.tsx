import * as React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SignInForm } from "@/components/auth/sign-in-form";

const mocks = vi.hoisted(() => ({
  signInEmail: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));

vi.mock("@/server/auth/client", () => ({
  authClient: { signIn: { email: mocks.signInEmail } },
}));

function getForm(): HTMLFormElement {
  const form = screen.getByLabelText("Email").closest("form");
  if (!(form instanceof HTMLFormElement)) {
    throw new Error("sign-in form not found");
  }
  return form;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolveFn, rejectFn) => {
    resolve = resolveFn;
    reject = rejectFn;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mocks.signInEmail.mockReset();
  mocks.push.mockReset();
  mocks.refresh.mockReset();
});

describe("SignInForm", () => {
  it("renders labelled email and password inputs plus a submit button", () => {
    render(<SignInForm />);

    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Sign in" })).toHaveAttribute("type", "submit");
    expect(screen.getByRole("link", { name: /forgot password/i })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
    expect(screen.getByRole("link", { name: "Create one" })).toHaveAttribute("href", "/sign-up");
  });

  it("declares native required constraints but opts the form out of native validation", () => {
    render(<SignInForm />);

    expect(screen.getByLabelText("Email")).toBeRequired();
    expect(screen.getByLabelText("Password")).toBeRequired();
    expect(getForm()).toHaveAttribute("novalidate");
  });

  it("submits the typed credentials and routes to the default destination", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });

    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-horse");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/");
    });
    expect(mocks.signInEmail).toHaveBeenCalledTimes(1);
    expect(mocks.signInEmail).toHaveBeenCalledWith({
      email: "ada@example.com",
      password: "correct-horse",
    });
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("honours the redirectTo prop", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });

    render(<SignInForm redirectTo="/dashboard" />);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-horse");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/dashboard");
    });
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("submits with the keyboard alone (Tab to the fields, Enter to submit)", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });

    render(<SignInForm />);
    await user.click(screen.getByLabelText("Email"));
    await user.keyboard("ada@example.com");
    await user.tab();
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText("Password")).toHaveFocus();
    await user.keyboard("correct-horse");
    await user.keyboard("{Enter}");

    expect(mocks.signInEmail).toHaveBeenCalledWith({
      email: "ada@example.com",
      password: "correct-horse",
    });
    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/");
    });
  });

  it("surfaces the auth error message and stays on the form", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockResolvedValue({
      data: null,
      error: { message: "Invalid email or password" },
    });

    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Email")).toBeEnabled();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it("falls back to a generic message when the auth error carries no message", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockResolvedValue({ data: null, error: {} });

    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });

  it("reports a thrown Error through the alert and re-enables the form", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockRejectedValue(new Error("Network unreachable"));

    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-horse");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Network unreachable");
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Password")).toBeEnabled();
  });

  it("ignores a non-Error rejection instead of crashing the form", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockRejectedValue("boom");

    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-horse");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("disables the fields and the submit button while the request is pending", async () => {
    const user = userEvent.setup();
    const pending = deferred<{ data: null; error: { message: string } | null }>();
    mocks.signInEmail.mockReturnValue(pending.promise);

    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-horse");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    const button = await screen.findByRole("button", { name: "Sign in" });
    await waitFor(() => {
      expect(button).toBeDisabled();
    });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText("Email")).toBeDisabled();
    expect(screen.getByLabelText("Password")).toBeDisabled();

    pending.resolve({ data: null, error: { message: "Session expired" } });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Session expired");
  });

  it("sends only one request when the form is submitted twice while pending", async () => {
    const pending = deferred<{ data: null; error: { message: string } | null }>();
    mocks.signInEmail.mockReturnValue(pending.promise);

    render(<SignInForm />);
    const form = getForm();

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(mocks.signInEmail).toHaveBeenCalledTimes(1);

    pending.resolve({ data: null, error: null });
    await waitFor(() => {
      expect(mocks.push).not.toHaveBeenCalled();
    });
  });

  it("cannot show client-side validation messages because only native constraints exist", async () => {
    const user = userEvent.setup();
    mocks.signInEmail.mockResolvedValue({ data: null, error: null });

    render(<SignInForm />);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    // The form opts out of native validation and has no schema of its own, so an
    // empty submission is forwarded to the auth client verbatim.
    await waitFor(() => {
      expect(mocks.signInEmail).toHaveBeenCalledTimes(1);
    });
    expect(mocks.signInEmail.mock.lastCall?.[0]).toMatchObject({ email: "", password: "" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
