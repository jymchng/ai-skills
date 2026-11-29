import { expect, test } from "@playwright/test";

/**
 * Public pages reachable from the footer must carry complete Open Graph and
 * Twitter metadata, and the contact form must show validation feedback.
 */

const ROUTES = [
  { href: "/terms-of-service", name: "Terms of Service" },
  { href: "/privacy-policy", name: "Privacy Policy" },
  { href: "/info", name: "Info" },
  { href: "/contact", name: "Contact" },
] as const;

test.describe("footer, legal pages and metadata", () => {
  for (const route of ROUTES) {
    test(`${route.href} is reachable from the footer and has OG + Twitter tags`, async ({
      page,
    }) => {
      await page.goto("/");
      await page
        .getByRole("navigation", { name: "Footer" })
        .getByRole("link", { name: route.name, exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`${route.href}$`));

      for (const property of ["og:title", "og:description", "og:url", "og:image"]) {
        await expect(page.locator(`meta[property="${property}"]`).first()).toHaveAttribute(
          "content",
          /.+/,
        );
      }
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
        "content",
        "summary_large_image",
      );
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /.+/);
    });
  }

  test("the contact form shows validation messages for an empty submit", async ({ page }) => {
    await page.goto("/contact");
    await page.getByRole("button", { name: /send message/i }).click();

    await expect(page.getByText("Enter your name.")).toBeVisible();
    await expect(page.getByText("Enter your email address.")).toBeVisible();
  });
});
