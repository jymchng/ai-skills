import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

export interface MigrationOptions {
  readonly url: string;
  /** Directory containing the SQL files and `meta/_journal.json` written by drizzle-kit. */
  readonly migrationsFolder: string;
}

/**
 * Applies every pending migration, in order, and returns. Safe to run repeatedly: applied
 * migrations are recorded in the database and skipped.
 *
 * It uses its own single connection, separate from the application pool, and always closes
 * it. Run it as one job per deployment (not once per replica): the migrator does not take
 * a cluster-wide lock, so concurrent runners can race.
 */
export async function runMigrations(options: MigrationOptions): Promise<void> {
  const client = postgres(options.url, { max: 1, onnotice: () => undefined });
  try {
    await migrate(drizzle(client), { migrationsFolder: options.migrationsFolder });
  } finally {
    await client.end({ timeout: 5 });
  }
}
