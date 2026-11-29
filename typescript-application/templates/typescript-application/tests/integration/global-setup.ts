import path from "node:path";

import { runMigrations } from "../../src/infrastructure/database/migrate";

/**
 * Runs once before the integration project. It refuses to start without a database
 * instead of skipping the suite: a green run that silently tested nothing is worse than a
 * red one, and CI must never be able to "pass" by losing its database.
 */
export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (url === undefined || url === "") {
    throw new Error(
      [
        "TEST_DATABASE_URL is not set, so the integration tests cannot run.",
        "Start PostgreSQL (`docker compose up -d db`) and set it, for example:",
        "  TEST_DATABASE_URL=postgres://app:app@127.0.0.1:5432/app_test pnpm test:integration",
        "or put it in .env. Run `pnpm test:unit` for the tests that need no database.",
      ].join("\n"),
    );
  }

  await runMigrations({ url, migrationsFolder: path.resolve("migrations") });
}
