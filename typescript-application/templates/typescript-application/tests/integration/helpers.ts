import { sql } from "drizzle-orm";

import { createApplication, type Application } from "../../src/bootstrap/application";
import {
  createDatabase,
  type DatabaseHandle,
} from "../../src/infrastructure/database/client";
import { createLogger } from "../../src/observability/logger";
import { testEnv } from "../fixtures/test-env";

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (url === undefined || url === "") {
    // global-setup.ts already fails the run with a full explanation; this is the backstop
    // for a file executed on its own.
    throw new Error("TEST_DATABASE_URL is not set.");
  }
  return url;
}

/** A second connection for arranging and inspecting data independently of the app. */
export function openTestDatabase(): DatabaseHandle {
  return createDatabase({
    url: testDatabaseUrl(),
    poolMax: 2,
    connectTimeoutSeconds: 5,
    statementTimeoutMs: 10_000,
  });
}

export async function truncateAll(database: DatabaseHandle): Promise<void> {
  await database.db.execute(sql`truncate table projects`);
}

export interface IntegrationContext {
  readonly application: Application;
  readonly database: DatabaseHandle;
  /** Stops the application (closing its pool) and the test connection. */
  close(): Promise<void>;
}

/**
 * The real application, composed exactly as in production, against the test database.
 * Requests are sent with `application.app.inject`, which skips the socket but exercises
 * every route, validator, repository query and constraint.
 */
export async function createIntegrationContext(): Promise<IntegrationContext> {
  const env = testEnv({ DATABASE_URL: testDatabaseUrl(), PORT: "0", HOST: "127.0.0.1" });
  const application = await createApplication(env, createLogger(env));
  const database = openTestDatabase();
  await truncateAll(database);

  return {
    application,
    database,
    async close() {
      await application.stop();
      await database.close(1);
    },
  };
}
