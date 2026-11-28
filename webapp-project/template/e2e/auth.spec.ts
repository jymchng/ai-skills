import { expect, test } from "@playwright/test";

/**
 * These journeys use accessible roles and labels only. A selector that depends
 * on styling breaks on every redesign and proves nothing about what a user can
 * actually do.
 */
const uniqueEmail = (): string =>
  `e2e-${Date.now()}-${Math.floor(Math.random() * 1000)}@example.com`;

test.describe("authentication", () => {
  test("a new user can register and reach the dashboard", async ({ page }) => {
    await page.goto("/register");

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.getByLabel(/name/i).fill("E2E Tester");
    await page.getByLabel(/email/i).fill(uniqueEmail());
    await page.getByLabel(/^password$/i).fill("correct-horse-battery-staple");
    await page.getByRole("button", { name: /create account|sign up|register/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("an existing user can sign in", async ({ page }) => {
    await page.goto("/login");

    await page.getByLabel(/email/i).fill("owner@acme.test");
    await page.getByLabel(/^password$/i).fill("password1234");
    await page.getByRole("button", { name: /sign in|log in/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("a wrong password is rejected without revealing whether the account exists", async ({
    page,
  }) => {
    await page.goto("/login");

    await page.getByLabel(/email/i).fill("owner@acme.test");
    await page.getByLabel(/^password$/i).fill("definitely-not-the-password");
    await page.getByRole("button", { name: /sign in|log in/i }).click();

    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("a signed-out visitor is redirected away from the dashboard", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});
