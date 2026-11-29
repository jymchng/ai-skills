import * as React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SignUpForm } from "@/components/auth/sign-up-form";

const mocks = vi.hoisted(() => ({
  signUpEmail: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));

vi.mock("@/server/auth/client", () => ({
  authClient: { signUp: { email: mocks.signUpEmail } },
}));

function getForm(): HTMLFormElement {
  const form = screen.getByLabelText("Name").closest("form");
  if (!(form instanceof HTMLFormElement)) {
    throw new Error("sign-up form not found");
  }
  return form;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolveFn) => {
    resolve = resolveFn;
  });
  return { promise, resolve };
}

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Name"), "Ada Lovelace");
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.type(screen.getByLabelText("Password"), "correct-horse");
}

beforeEach(() => {
  mocks.signUpEmail.mockReset();
  mocks.push.mockReset();
  mocks.refresh.mockReset();
});

describe("SignUpForm", () => {
  it("renders name, email and password inputs plus a submit button", () => {
    render(<SignUpForm />);

    expect(screen.getByLabelText("Name")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Create account" })).toHaveAttribute(
      "type",
      "submit",
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  });

  it("declares native constraints while opting the form out of native validation", () => {
    render(<SignUpForm />);

    expect(screen.getByLabelText("Name")).toBeRequired();
    expect(screen.getByLabelText("Email")).toBeRequired();
    const password = screen.getByLabelText("Password");
    expect(password).toBeRequired();
    expect(password).toHaveAttribute("minlength", "8");
    expect(getForm()).toHaveAttribute("novalidate");
  });

  it("creates the account with the typed details and routes to the default destination", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });

    render(<SignUpForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/");
    });
    expect(mocks.signUpEmail).toHaveBeenCalledTimes(1);
    expect(mocks.signUpEmail).toHaveBeenCalledWith({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "correct-horse",
    });
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("honours the redirectTo prop", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });

    render(<SignUpForm redirectTo="/onboarding" />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/onboarding");
    });
  });

  it("submits with the keyboard alone (Tab through the fields, Enter to submit)", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });

    render(<SignUpForm />);
    await user.click(screen.getByLabelText("Name"));
    await user.keyboard("Ada Lovelace");
    await user.tab();
    expect(screen.getByLabelText("Email")).toHaveFocus();
    await user.keyboard("ada@example.com");
    await user.tab();
    expect(screen.getByLabelText("Password")).toHaveFocus();
    await user.keyboard("correct-horse");
    await user.keyboard("{Enter}");

    expect(mocks.signUpEmail).toHaveBeenCalledWith({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "correct-horse",
    });
    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/");
    });
  });

  it("surfaces the auth error message and keeps the user on the form", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockResolvedValue({
      data: null,
      error: { message: "User already exists" },
    });

    render(<SignUpForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("User already exists");
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Create account" })).toBeEnabled();
    expect(screen.getByLabelText("Email")).toHaveValue("ada@example.com");
  });

  it("falls back to a generic account-creation message when the error has none", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockResolvedValue({ data: null, error: {} });

    render(<SignUpForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not create your account.");
  });

  it("reports a thrown Error through the alert and re-enables the form", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockRejectedValue(new Error("Sign-up service unavailable"));

    render(<SignUpForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-up service unavailable");
    expect(screen.getByLabelText("Password")).toBeEnabled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("falls back to a generic message when a non-Error value is thrown", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockRejectedValue("kaboom");

    render(<SignUpForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Try again.");
  });

  it("disables the fields and the submit button while the request is pending", async () => {
    const user = userEvent.setup();
    const pending = deferred<{ data: null; error: { message: string } }>();
    mocks.signUpEmail.mockReturnValue(pending.promise);

    render(<SignUpForm />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    const button = await screen.findByRole("button", { name: "Create account" });
    await waitFor(() => {
      expect(button).toBeDisabled();
    });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText("Name")).toBeDisabled();
    expect(screen.getByLabelText("Password")).toBeDisabled();

    pending.resolve({ data: null, error: { message: "Email taken" } });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Create account" })).toBeEnabled();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Email taken");
  });

  it("sends only one request when the form is submitted twice while pending", async () => {
    const pending = deferred<{ data: null; error: null }>();
    mocks.signUpEmail.mockReturnValue(pending.promise);

    render(<SignUpForm />);
    const form = getForm();

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(mocks.signUpEmail).toHaveBeenCalledTimes(1);

    pending.resolve({ data: null, error: null });
    await waitFor(() => {
      expect(mocks.signUpEmail).toHaveBeenCalledTimes(1);
    });
  });

  it("forwards an empty submission instead of blocking it client-side", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockResolvedValue({ data: null, error: null });

    render(<SignUpForm />);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    // Only native constraints exist and the form disables them, so nothing is
    // rejected before the request leaves the component.
    await waitFor(() => {
      expect(mocks.signUpEmail).toHaveBeenCalledTimes(1);
    });
    expect(mocks.signUpEmail.mock.lastCall?.[0]).toMatchObject({
      name: "",
      email: "",
      password: "",
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("accepts a password shorter than the declared minimum because validation is off", async () => {
    const user = userEvent.setup();
    mocks.signUpEmail.mockResolvedValue({ data: null, error: null });

    render(<SignUpForm />);
    await user.type(screen.getByLabelText("Name"), "Ada Lovelace");
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(mocks.signUpEmail).toHaveBeenCalledTimes(1);
    });
    expect(mocks.signUpEmail.mock.lastCall?.[0]).toMatchObject({ password: "short" });
  });
});
