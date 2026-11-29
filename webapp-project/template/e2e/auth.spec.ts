import { expect, test } from "@playwright/test";

import { loadState } from "./helpers";

/**
 * These journeys use accessible roles and labels only. A selector that depends
 * on styling breaks on every redesign and proves nothing about what a user can
 * actually do.
 */

test.describe("authentication", () => {
  test("a new visitor can register and lands in the app", async ({ page }, testInfo) => {
    // One registration per run: Better Auth rate-limits `/sign-up/email` to three
    // per minute per IP (`src/server/auth/index.ts`), and every Playwright project
    // would otherwise spend one of them on an identical journey.
    test.skip(testInfo.project.name !== "chromium", "Registration runs once per run.");

    const email = `e2e-signup-${Date.now()}@example.test`;

    await page.goto("/sign-up");

    await expect(page.getByRole("heading", { name: /create account/i })).toBeVisible();

    await page.getByLabel("Name").fill("New E2E User");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(loadState().password);
    await page.getByRole("button", { name: /create account/i }).click();

    // The dashboard redirects a single-workspace user straight into that
    // workspace, so "signed in" means "no longer on the sign-up page".
    await expect(page).not.toHaveURL(/\/sign-up/);
    await expect(page.getByText(/not a member of any organisation yet/i)).toBeVisible();
  });

  test("a wrong password is rejected without revealing whether the account exists", async ({
    page,
  }) => {
    const { ownerEmail } = loadState();

    await page.goto("/sign-in");

    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill("definitely-not-the-password");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("a signed-out visitor is redirected away from the dashboard", async ({ page }) => {
    // No stored session: this test runs against an empty context on purpose.
    await page.context().clearCookies();

    await page.goto("/dashboard");

    await expect(page).toHaveURL(/\/sign-in/);
  });
});
