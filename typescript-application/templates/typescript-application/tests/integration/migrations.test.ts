import { spawnSync } from "node:child_process";
import path from "node:path";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { runMigrations } from "../../src/infrastructure/database/migrate";
import { openTestDatabase, testDatabaseUrl } from "./helpers";

const migrationsFolder = path.resolve("migrations");

describe("migrations", () => {
  const database = openTestDatabase();

  afterAll(async () => {
    await database.close(1);
  });

  it("are idempotent: applying them again changes nothing and does not fail", async () => {
    await runMigrations({ url: testDatabaseUrl(), migrationsFolder });
    await expect(
      runMigrations({ url: testDatabaseUrl(), migrationsFolder }),
    ).resolves.toBeUndefined();
  });

  it("create the schema the application expects", async () => {
    const columns = await database.db.execute<{ column_name: string }>(
      sql`select column_name from information_schema.columns where table_name = 'projects' order by 1`,
    );
    expect(columns.map((row) => row.column_name)).toEqual([
      "created_at",
      "description",
      "id",
      "name",
      "updated_at",
    ]);

    const indexes = await database.db.execute<{ indexname: string }>(
      sql`select indexname from pg_indexes where tablename = 'projects' order by 1`,
    );
    expect(indexes.map((row) => row.indexname)).toEqual(
      expect.arrayContaining(["projects_name_unique", "projects_created_at_id_idx"]),
    );
  });

  it("fail loudly when the folder has no journal", async () => {
    await expect(
      runMigrations({ url: testDatabaseUrl(), migrationsFolder: path.resolve("src") }),
    ).rejects.toThrow();
  });
});

describe("scripts/migrate.ts", () => {
  const run = (env: Record<string, string>) =>
    spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
      env: { PATH: process.env.PATH ?? "", ...env },
      encoding: "utf8",
      timeout: 60_000,
    });

  it("exits 0 and says so when migrations apply", () => {
    const result = run({ DATABASE_URL: testDatabaseUrl() });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Migrations applied.");
  });

  it("exits 1 with a configuration message, and no secret, when DATABASE_URL is bad", () => {
    const result = run({ DATABASE_URL: "mysql://user:topsecret@host/db" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DATABASE_URL");
    expect(result.stderr).not.toContain("topsecret");
  });

  it("exits 1 when the database cannot be reached", () => {
    const result = run({ DATABASE_URL: "postgres://app:app@127.0.0.1:1/app" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Migration failed");
  });
});
