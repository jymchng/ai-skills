import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OrgSwitcher } from "@/components/layout/org-switcher";

const mocks = vi.hoisted(() => ({
  pathname: "/organisations/acme/dashboard",
  push: vi.fn(),
}));

// WHY: `next/navigation` reads the App Router context, which does not exist in jsdom.
vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: mocks.push, replace: vi.fn(), refresh: vi.fn() }),
}));

// WHY: `next/link` needs the App Router to prefetch; the mock turns a click into
// the router navigation that Next performs at runtime.
vi.mock("next/link", async () => {
  const React = await import("react");
  const { useRouter } = await import("next/navigation");

  return {
    default: React.forwardRef(function LinkMock(
      { href, children, onClick, ...props }: React.ComponentProps<"a">,
      ref: React.Ref<HTMLAnchorElement>,
    ) {
      const router = useRouter();

      return React.createElement(
        "a",
        {
          ...props,
          ref,
          href: String(href),
          onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
            onClick?.(event);
            event.preventDefault();
            router.push(String(href));
          },
        },
        children,
      );
    }),
  };
});

const ORGANISATIONS = [
  { id: "org_1", name: "Acme Inc", slug: "acme" },
  { id: "org_2", name: "Globex", slug: "globex" },
];

beforeEach(() => {
  mocks.pathname = "/organisations/acme/dashboard";
  mocks.push.mockClear();
});

describe("OrgSwitcher", () => {
  it("labels the trigger with the organisation taken from the URL", () => {
    render(<OrgSwitcher organisations={ORGANISATIONS} />);

    expect(
      screen.getByRole("button", { name: "Current organisation: Acme Inc" }),
    ).toBeInTheDocument();
  });

  it("falls back to the first organisation when the URL names an unknown one", () => {
    mocks.pathname = "/organisations/unknown/dashboard";
    render(<OrgSwitcher organisations={ORGANISATIONS} />);

    expect(
      screen.getByRole("button", { name: "Current organisation: Acme Inc" }),
    ).toBeInTheDocument();
  });

  it("asks the user to choose while no organisation exists", () => {
    render(<OrgSwitcher organisations={[]} />);

    expect(screen.getByRole("button", { name: "Select organisation" })).toBeInTheDocument();
  });

  it("lists every organisation and flags the active one", async () => {
    const user = userEvent.setup();
    render(<OrgSwitcher organisations={ORGANISATIONS} />);

    await user.click(screen.getByRole("button", { name: /Current organisation/ }));

    const active = await screen.findByRole("menuitem", { name: /Acme Inc/ });
    const other = screen.getByRole("menuitem", { name: /Globex/ });

    expect(active).toHaveAttribute("aria-current", "true");
    expect(other).not.toHaveAttribute("aria-current");
    expect(other).toHaveAttribute("href", "/organisations/globex");
  });

  it("navigates to the organisation picked from the menu", async () => {
    const user = userEvent.setup();
    render(<OrgSwitcher organisations={ORGANISATIONS} />);

    await user.click(screen.getByRole("button", { name: /Current organisation/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Globex/ }));

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/organisations/globex");
    });
  });

  it("shows a placeholder instead of an empty menu", async () => {
    const user = userEvent.setup();
    render(<OrgSwitcher organisations={[]} />);

    await user.click(screen.getByRole("button", { name: "Select organisation" }));

    expect(await screen.findByText("No organisations yet")).toBeInTheDocument();
  });

  it("always offers a way to create an organisation", async () => {
    const user = userEvent.setup();
    render(<OrgSwitcher organisations={[]} />);

    await user.click(screen.getByRole("button", { name: "Select organisation" }));

    const create = await screen.findByRole("menuitem", { name: /new organisation/i });
    expect(create).toHaveAttribute("href", "/organisations/new");
  });
});
