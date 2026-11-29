import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;

export interface DatabaseOptions {
  readonly url: string;
  readonly poolMax: number;
  readonly connectTimeoutSeconds: number;
  readonly statementTimeoutMs: number;
}

export interface DatabaseHandle {
  readonly db: Database;
  /** Resolves when the database answers a trivial query; rejects otherwise. */
  ping(): Promise<void>;
  /** Waits for in-flight queries (up to `timeoutSeconds`), then closes the pool. */
  close(timeoutSeconds?: number): Promise<void>;
}

/**
 * One pooled client per process. postgres.js connects lazily, so creating a handle never
 * fails because the database is down; `ping()` is what readiness checks use.
 *
 * `statement_timeout` is set on every connection so a runaway query cannot hold a pool
 * slot indefinitely.
 */
export function createDatabase(options: DatabaseOptions): DatabaseHandle {
  const client = postgres(options.url, {
    max: options.poolMax,
    connect_timeout: options.connectTimeoutSeconds,
    idle_timeout: 30,
    connection: { statement_timeout: options.statementTimeoutMs },
    // NOTICE messages (for example "relation already exists, skipping") are not errors.
    onnotice: () => undefined,
  });

  const db = drizzle(client, { schema });

  return {
    db,
    async ping() {
      await client`select 1`;
    },
    async close(timeoutSeconds = 5) {
      await client.end({ timeout: timeoutSeconds });
    },
  };
}
