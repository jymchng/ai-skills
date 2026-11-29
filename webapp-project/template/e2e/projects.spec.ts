import { expect, test } from "@playwright/test";

import { loadState } from "./helpers";

/**
 * The project slice is the template's worked example of the full write path:
 * form -> Server Action -> Zod -> authorisation -> database -> revalidation.
 * These journeys start signed in as the organisation owner (storage state built
 * by `e2e/global-setup.ts`), which keeps them focused on the project slice
 * rather than on signing in again.
 */
test.describe("projects", () => {
  test("a member can create a project and see it listed", async ({ page }) => {
    const { orgSlug } = loadState();

    await page.goto(`/${orgSlug}/projects`);
    await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();

    await page
      .getByRole("link", { name: /new project/i })
      .first()
      .click();

    const name = `E2E project ${Date.now()}`;
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Description").fill("Created by the end-to-end suite");
    await page.getByRole("button", { name: /create project/i }).click();

    await expect(page).toHaveURL(new RegExp(`/${orgSlug}/projects$`));
    await expect(page.getByRole("link", { name })).toBeVisible();
  });

  test("an empty project name is rejected by the server and reported in the form", async ({
    page,
  }) => {
    const { orgSlug } = loadState();

    await page.goto(`/${orgSlug}/projects/new`);
    await page.getByRole("button", { name: /create project/i }).click();

    // The form is `noValidate`, so the browser does not block an empty name: the
    // Server Action validates it and the failure comes back as an alert.
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/projects\/new$/);
  });
});
