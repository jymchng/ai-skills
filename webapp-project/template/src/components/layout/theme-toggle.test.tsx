import * as React from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ThemeToggle } from "@/components/layout/theme-toggle";

const mocks = vi.hoisted(() => ({
  setTheme: vi.fn(),
  theme: "system" as string | undefined,
  resolvedTheme: "light" as string | undefined,
}));

// WHY: next-themes needs a provider and localStorage; jsdom has neither, and the
// component only depends on the three values returned here.
vi.mock("next-themes", () => ({
  useTheme: () => ({
    setTheme: mocks.setTheme,
    theme: mocks.theme,
    resolvedTheme: mocks.resolvedTheme,
  }),
}));

async function openMenu() {
  const user = userEvent.setup();
  render(<ThemeToggle />);
  await user.click(screen.getByRole("button", { name: "Toggle theme" }));

  return user;
}

beforeEach(() => {
  mocks.theme = "system";
  mocks.resolvedTheme = "light";
});

describe("ThemeToggle", () => {
  it("exposes a labelled trigger button", () => {
    render(<ThemeToggle />);

    expect(screen.getByRole("button", { name: "Toggle theme" })).toBeEnabled();
  });

  it("offers every theme choice in the menu", async () => {
    await openMenu();

    expect(await screen.findByRole("menuitem", { name: /^Light/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^Dark/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^System/ })).toBeInTheDocument();
  });

  it("applies the theme the user selects", async () => {
    const user = await openMenu();

    await user.click(await screen.findByRole("menuitem", { name: /^Dark/ }));

    expect(mocks.setTheme).toHaveBeenCalledWith("dark");
    expect(mocks.setTheme).toHaveBeenCalledTimes(1);
  });

  it("applies the explicit light and system choices too", async () => {
    const user = await openMenu();

    await user.click(await screen.findByRole("menuitem", { name: /^Light/ }));
    expect(mocks.setTheme).toHaveBeenLastCalledWith("light");

    await user.click(screen.getByRole("button", { name: "Toggle theme" }));
    await user.click(await screen.findByRole("menuitem", { name: /^System/ }));
    expect(mocks.setTheme).toHaveBeenLastCalledWith("system");
  });

  it("marks the active theme in the menu", async () => {
    mocks.theme = "dark";
    await openMenu();

    const dark = await screen.findByRole("menuitem", { name: /^Dark/ });
    expect(within(dark).getByText("Active")).toBeInTheDocument();
    expect(
      within(screen.getByRole("menuitem", { name: /^Light/ })).queryByText("Active"),
    ).not.toBeInTheDocument();
  });

  it("shows a moon while the resolved theme is dark and a sun otherwise", () => {
    mocks.resolvedTheme = "dark";
    const { container: dark } = render(<ThemeToggle />);
    expect(dark.querySelector("svg.lucide-moon")).not.toBeNull();

    mocks.resolvedTheme = "light";
    const { container: light } = render(<ThemeToggle />);
    expect(light.querySelector("svg.lucide-sun")).not.toBeNull();
  });

  it("merges a caller className onto the trigger", () => {
    render(<ThemeToggle className="size-8" />);

    expect(screen.getByRole("button", { name: "Toggle theme" })).toHaveClass("size-8");
  });
});
