import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserNav } from "@/components/layout/user-nav";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

// WHY: `next/navigation` reads the App Router context, which does not exist in jsdom.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));

// WHY: `next/link` prefetches through the App Router, which jsdom cannot provide.
vi.mock("next/link", async () => {
  const React = await import("react");

  return {
    default: React.forwardRef(function LinkMock(
      { href, children, ...props }: React.ComponentProps<"a">,
      ref: React.Ref<HTMLAnchorElement>,
    ) {
      return React.createElement("a", { ...props, ref, href: String(href) }, children);
    }),
  };
});

const USER = {
  id: "user_1",
  name: "Ada Lovelace",
  email: "ada@example.com",
  image: null,
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openMenu(user = USER) {
  const actor = userEvent.setup();
  render(<UserNav user={user} />);
  await actor.click(screen.getByRole("button", { name: `Account menu for ${user.name}` }));

  return actor;
}

describe("UserNav", () => {
  it("shows the signed-in user on the trigger", () => {
    render(<UserNav user={USER} />);

    const trigger = screen.getByRole("button", { name: "Account menu for Ada Lovelace" });
    expect(trigger).toHaveTextContent("Ada Lovelace");
    // No avatar image is configured, so the fallback initials must show.
    expect(trigger).toHaveTextContent("AL");
  });

  it("falls back to the email initial when the user has no name", () => {
    render(<UserNav user={{ ...USER, name: "" }} />);

    expect(screen.getByRole("button", { name: /^Account menu for$/ })).toHaveTextContent("AD");
  });

  it("opens a menu with the user's details and a settings link", async () => {
    const actor = await openMenu();

    expect(await screen.findByText("ada@example.com")).toBeInTheDocument();

    const settings = screen.getByRole("menuitem", { name: /Settings/ });
    expect(settings).toHaveAttribute("href", "/settings");
    expect(screen.getByRole("menuitem", { name: /Sign out/ })).toBeInTheDocument();

    // Closing the menu again leaves no stray menu items behind.
    await actor.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menuitem")).not.toBeInTheDocument();
    });
  });

  it("signs out through the auth endpoint and returns to the sign-in page", async () => {
    const actor = await openMenu();

    await actor.click(await screen.findByRole("menuitem", { name: /Sign out/ }));

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/sign-in");
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/auth/sign-out");
    expect(init).toMatchObject({ method: "POST" });
    expect(mocks.refresh).toHaveBeenCalled();
  });
});
