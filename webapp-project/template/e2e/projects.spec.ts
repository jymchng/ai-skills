import { expect, test } from "@playwright/test";

/**
 * The project slice is the template's worked example of the full write path:
 * form -> Server Action -> Zod -> authorisation -> database -> revalidation.
 */
test.describe("projects", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill("owner@acme.test");
    await page.getByLabel(/^password$/i).fill("password1234");
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("a member can create a project and see it listed", async ({ page }) => {
    await page.goto("/orgs/acme/projects");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/project/i);

    await page.getByRole("link", { name: /new project|create project/i }).click();

    const name = `E2E project ${Date.now()}`;
    await page.getByLabel(/name/i).fill(name);
    await page.getByLabel(/description/i).fill("Created by the end-to-end suite");
    await page.getByRole("button", { name: /create project/i }).click();

    await expect(page).toHaveURL(/\/orgs\/acme\/projects/);
    await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  });

  test("an empty name is rejected before submission", async ({ page }) => {
    await page.goto("/orgs/acme/projects/new");

    await page.getByRole("button", { name: /create project/i }).click();

    await expect(page.getByText(/name/i).first()).toBeVisible();
    await expect(page).toHaveURL(/\/projects\/new/);
  });
});
