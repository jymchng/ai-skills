import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a real Next.js server and a real database: the
 * journeys they cover (sign-up, tenant switching, cross-tenant denial) cannot
 * be proven by a component test. No arbitrary sleeps - Playwright's web-first
 * assertions do the waiting.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
const isCI = Boolean(process.env.CI);

/**
 * The journeys write rows, so they are only allowed to run against a disposable
 * database. Failing here - before a browser starts - is much cheaper than
 * discovering after the fact that the development database has three E2E
 * workspaces in it.
 */
if (!process.env["TEST_DATABASE_URL"] && !process.env["E2E_DATABASE_URL"]) {
  throw new Error(
    "Set TEST_DATABASE_URL (or E2E_DATABASE_URL) to a disposable PostgreSQL database before running the end-to-end suite.",
  );
}

export default defineConfig({
  testDir: "./e2e",
  // Creates the accounts and organisations every spec reuses, and writes the
  // signed-in browser state to e2e/.auth/owner.json.
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  ...(isCI ? { workers: 2 } : {}),
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: isCI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    // Every spec starts signed in as the organisation owner unless it says
    // otherwise; `auth.spec.ts` clears the cookies where anonymity is the point.
    storageState: "./e2e/.auth/owner.json",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    testIdAttribute: "data-testid",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    // A local run uses the dev server so a missing build is not a prerequisite;
    // CI exercises the production server, which is the artefact that ships.
    command: isCI ? "pnpm start" : "pnpm dev",
    url: baseURL,
    reuseExistingServer: !isCI,
    timeout: 120_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
