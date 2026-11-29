import { describe, expect, it } from "vitest";

import { ConfigError, loadEnv, loadMigrationEnv } from "../../../src/config/env";

const VALID_URL = "postgres://app:s3cret-value@db.internal:5432/app";

describe("loadEnv", () => {
  it("applies defaults for everything except DATABASE_URL", () => {
    const env = loadEnv({ DATABASE_URL: VALID_URL });

    expect(env).toMatchObject({
      NODE_ENV: "development",
      HOST: "0.0.0.0",
      PORT: 3000,
      LOG_LEVEL: "info",
      DATABASE_POOL_MAX: 10,
      TRUST_PROXY: false,
      OPENAPI_ENABLED: true,
    });
  });

  it("coerces numeric and boolean strings", () => {
    const env = loadEnv({
      DATABASE_URL: VALID_URL,
      PORT: "8080",
      TRUST_PROXY: "true",
      OPENAPI_ENABLED: "false",
      SHUTDOWN_TIMEOUT_MS: "2500",
    });

    expect(env.PORT).toBe(8080);
    expect(env.TRUST_PROXY).toBe(true);
    expect(env.OPENAPI_ENABLED).toBe(false);
    expect(env.SHUTDOWN_TIMEOUT_MS).toBe(2500);
  });

  it("accepts both postgres:// and postgresql:// URLs", () => {
    expect(loadEnv({ DATABASE_URL: "postgresql://u:p@h/db" }).DATABASE_URL).toContain(
      "h/db",
    );
  });

  it("fails fast when DATABASE_URL is missing", () => {
    expect(() => loadEnv({})).toThrow(ConfigError);
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it("rejects a DATABASE_URL that is not a PostgreSQL URL", () => {
    expect(() => loadEnv({ DATABASE_URL: "mysql://u:p@h/db" })).toThrow(/DATABASE_URL/);
  });

  it.each([
    ["PORT", "70000"],
    ["PORT", "not-a-number"],
    ["LOG_LEVEL", "verbose"],
    ["NODE_ENV", "staging"],
    ["DATABASE_POOL_MAX", "0"],
    ["TRUST_PROXY", "maybe"],
  ])("rejects %s=%s", (name, value) => {
    expect(() => loadEnv({ DATABASE_URL: VALID_URL, [name]: value })).toThrow(
      ConfigError,
    );
  });

  it("reports every problem at once", () => {
    try {
      loadEnv({ PORT: "-1", LOG_LEVEL: "loud" });
      expect.unreachable("loadEnv should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const { problems } = error as ConfigError;
      expect(problems.map((problem) => problem.split(":")[0])).toEqual(
        expect.arrayContaining(["PORT", "LOG_LEVEL", "DATABASE_URL"]),
      );
    }
  });

  it("never echoes a configuration value in its error message", () => {
    const secretUrl = "mysql://user:hunter2-password@h/db";
    let message = "";
    try {
      loadEnv({ DATABASE_URL: secretUrl });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("DATABASE_URL");
    expect(message).not.toContain("hunter2-password");
  });
});

describe("loadMigrationEnv", () => {
  it("needs only DATABASE_URL and defaults the migrations directory", () => {
    expect(loadMigrationEnv({ DATABASE_URL: VALID_URL })).toEqual({
      DATABASE_URL: VALID_URL,
      MIGRATIONS_DIR: "migrations",
    });
  });

  it("fails without DATABASE_URL", () => {
    expect(() => loadMigrationEnv({})).toThrow(/DATABASE_URL/);
  });
});
