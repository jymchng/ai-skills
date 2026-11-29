import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";

import { createTestClient } from "@/db/test-client";
import * as relations from "@/db/relations";
import * as schema from "@/db/schema";

/**
 * Shared harness for the integration suite.
 *
 * WHY a separate connection instead of the application's `db` export: the app
 * client is a `globalThis` singleton opened from `DATABASE_URL`, so a test that
 * leaked a row would leave it in the development database and a test that closed
 * the client would break every later file in the same worker. Here the suite
 * opens one connection, hands it to the service/repository functions through
 * their `database` parameter, and closes it at the end of the file.
 *
 * WHY `TEST_DATABASE_URL` is mandatory rather than defaulted: silently falling
 * back to `DATABASE_URL` means a misconfigured CI job can truncate real data.
 * A missing variable has to fail loudly, so `describe.skipIf(!hasTestDatabase)`
 * makes the absence visible in the report instead of hiding it.
 *
 * The schema is migrated by `pnpm db:migrate` against `TEST_DATABASE_URL`
 * before the suite runs (see references/testing.md); the helper below only
 * truncates, it never creates tables, so a missing migration surfaces as a
 * query error rather than being papered over.
 */

/** True when `TEST_DATABASE_URL` is set; integration files gate on it. */
export const hasTestDatabase = Boolean(process.env["TEST_DATABASE_URL"]);

/** Tables truncated between tests, children first so cascades are explicit. */
const tenantTables = [
  "projects",
  "memberships",
  "subscriptions",
  "organisations",
  "sessions",
  "accounts",
  "verifications",
  "users",
] as const;

export type TestDatabase = ReturnType<typeof createTestDatabase>;

/**
 * Opens a Drizzle client bound to the throwaway database.
 *
 * The relations are merged exactly as `src/db/index.ts` does so that
 * `database.query.organisations.findFirst({ with: { ... } })` behaves the same
 * way in a test as in production code.
 */
export function createTestDatabase() {
  const client = createTestClient();

  try {
    const database = drizzle(client, {
      schema: { ...schema, ...relations },
      casing: "snake_case",
    });

    return { database, client, close: () => client.end({ timeout: 5 }) };
  } catch (error) {
    void client.end({ timeout: 5 });
    throw error;
  }
}

/**
 * Empties every table and restarts identity, so each test starts from a blank
 * database regardless of what the previous one inserted.
 *
 * `sql.raw` is safe here for the reason it is usually unsafe elsewhere: the
 * table list is a compile-time tuple in this module, so no request data reaches
 * the statement.
 */
export async function truncateAll({ database }: { database: TestDatabase["database"] }) {
  await database.execute(
    sql.raw(`truncate table ${tenantTables.join(", ")} restart identity cascade`),
  );
}
