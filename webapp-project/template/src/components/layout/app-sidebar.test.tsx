import * as React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppSidebar } from "@/components/layout/app-sidebar";
import type { NavItem } from "@/types";

const mocks = vi.hoisted(() => ({ pathname: "/projects" }));

// WHY: `next/navigation` reads the App Router context, which does not exist in jsdom.
vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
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

const ITEMS: NavItem[] = [
  { href: "/", label: "Overview", icon: "layout-dashboard", exact: true },
  { href: "/projects", label: "Projects", icon: "folder-kanban" },
  { href: "/settings", label: "Settings", icon: "settings" },
];

function renderSidebar(items: NavItem[] = ITEMS) {
  return render(<AppSidebar items={items} />);
}

beforeEach(() => {
  mocks.pathname = "/projects";
});

describe("AppSidebar", () => {
  it("renders the sidebar landmark with a link for every item", () => {
    renderSidebar();

    expect(screen.getByRole("complementary", { name: "Sidebar" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeInTheDocument();

    for (const item of ITEMS) {
      expect(screen.getByRole("link", { name: item.label })).toHaveAttribute("href", item.href);
    }
  });

  it("marks the item matching the current path as the active page", () => {
    renderSidebar();

    expect(screen.getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Settings" })).not.toHaveAttribute("aria-current");
  });

  it("keeps a section active while a nested route is open", () => {
    mocks.pathname = "/projects/42/tasks";
    renderSidebar();

    expect(screen.getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
  });

  it("does not treat a look-alike prefix as the same section", () => {
    mocks.pathname = "/projects-archive";
    renderSidebar();

    expect(screen.getByRole("link", { name: "Projects" })).not.toHaveAttribute("aria-current");
  });

  it("respects exact matching for the root route", () => {
    mocks.pathname = "/";
    renderSidebar();

    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  });

  it("does not mark the root route active on a deeper page", () => {
    mocks.pathname = "/projects";
    renderSidebar();

    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current");
  });

  it("ignores a trailing slash on the item href", () => {
    mocks.pathname = "/settings/profile";
    renderSidebar([{ href: "/settings/", label: "Settings" }]);

    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
  });

  it("falls back to a circle icon for an unknown icon name", () => {
    const { container } = renderSidebar([
      { href: "/reports", label: "Reports", icon: "not-a-real-icon" },
    ]);

    expect(container.querySelector("svg.lucide-circle")).not.toBeNull();
  });

  it("resolves kebab-case, camelCase and spaced icon names", () => {
    const { container } = renderSidebar([
      { href: "/a", label: "A", icon: "folder-kanban" },
      { href: "/b", label: "B", icon: "folderKanban" },
      { href: "/c", label: "C", icon: "Folder Kanban" },
      { href: "/d", label: "D" },
    ]);

    expect(container.querySelectorAll("svg.lucide-folder-kanban")).toHaveLength(3);
    expect(container.querySelectorAll("svg.lucide-circle")).toHaveLength(1);
  });

  it("shows a hint instead of an empty list when there are no items", () => {
    renderSidebar([]);

    expect(screen.getByText("No navigation items.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("links the brand back to the dashboard", () => {
    renderSidebar();

    expect(screen.getByRole("link", { name: /workspace/i })).toHaveAttribute("href", "/");
  });
});
