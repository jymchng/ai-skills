import { defineConfig } from "drizzle-kit";

// Used by `pnpm db:generate`, which only diffs schema.ts against the committed migrations
// and needs no database. Applying migrations is done by scripts/migrate.ts instead, so
// the production image does not need drizzle-kit.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/infrastructure/database/schema.ts",
  out: "./migrations",
});
