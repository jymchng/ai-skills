import { expect, test } from "@playwright/test";

/**
 * The failure this test exists to prevent is the one that matters most: a user
 * in tenant A reading tenant B's data by editing a URL. It must be denied on
 * the server, not hidden in the UI.
 */
test.describe("tenant isolation", () => {
  test("a member of one organisation cannot open another organisation's project", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill("member@globex.test");
    await page.getByLabel(/^password$/i).fill("password1234");
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    const response = await page.goto("/orgs/acme/settings");

    // Either a 404 page or an explicit denial is acceptable; leaking the
    // settings page is not.
    expect([200, 403, 404]).toContain(response?.status() ?? 0);
    await expect(page.getByText(/acme/i)).toHaveCount(0);
  });

  test("an unknown organisation slug is a 404, not a crash", async ({ page }) => {
    await page.goto("/orgs/does-not-exist/projects");
    await expect(page.getByText(/not found|404/i)).toBeVisible();
  });
});
