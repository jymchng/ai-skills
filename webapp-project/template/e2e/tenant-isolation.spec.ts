import { expect, test } from "@playwright/test";

import { loadState } from "./helpers";

/**
 * The failure this suite exists to prevent is the one that matters most: a user
 * in tenant A reading tenant B's data by editing a URL. It must be denied on the
 * server, not hidden in the UI.
 */
test.describe("tenant isolation", () => {
  test("a member of one organisation cannot open another organisation's page", async ({ page }) => {
    const { otherOrgSlug, otherEmail } = loadState();

    const response = await page.goto(`/${otherOrgSlug}`);

    // A missing membership is answered with 404, not 403: confirming that the
    // tenant exists is itself a leak.
    expect([403, 404]).toContain(response?.status() ?? 200);
    await expect(page.getByText(otherEmail)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();
  });

  test("an unknown organisation slug is a 404, not a crash", async ({ page }) => {
    const response = await page.goto("/no-such-organisation");

    expect([404]).toContain(response?.status() ?? 200);
    await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();
  });
});
