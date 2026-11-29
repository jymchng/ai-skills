import path from "node:path";

import { ConfigError, loadMigrationEnv } from "../src/config/env";
import { runMigrations } from "../src/infrastructure/database/migrate";

/**
 * Command-line entry point: `pnpm db:migrate` (from source) or
 * `node dist/migrate.js` (from the built image). Exit code 0 on success, 1 on failure.
 */
async function main(): Promise<number> {
  try {
    const env = loadMigrationEnv();
    await runMigrations({
      url: env.DATABASE_URL,
      migrationsFolder: path.resolve(env.MIGRATIONS_DIR),
    });
    process.stdout.write("Migrations applied.\n");
    return 0;
  } catch (error) {
    const message =
      error instanceof ConfigError
        ? error.message
        : `Migration failed: ${error instanceof Error ? error.message : String(error)}`;
    process.stderr.write(`${message}\n`);
    return 1;
  }
}

process.exitCode = await main();
