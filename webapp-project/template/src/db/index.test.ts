import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as DbIndexModule from "./index";

/**
 * `src/db/index.ts` owns the process-wide connection. Nothing here may open a
 * real socket: the `postgres` driver is mocked and `drizzle-orm/postgres-js` is
 * replaced so the tests observe exactly how the client is wired.
 */

const mocks = vi.hoisted(() => {
  const client = { marker: "postgres-client", end: vi.fn() };
  const instance: Record<string, unknown> = { marker: "drizzle-instance" };
  return { client, instance, postgres: vi.fn(), drizzle: vi.fn() };
});

vi.mock("postgres", () => ({ default: mocks.postgres }));
vi.mock("drizzle-orm/postgres-js", () => ({ drizzle: mocks.drizzle }));

const DATABASE_URL = "postgresql://user:pass@localhost:5432/app";

type DbModule = typeof DbIndexModule;

async function loadDbModule(): Promise<DbModule> {
  vi.resetModules();
  return import("./index");
}

function clearGlobalDb(): void {
  delete (globalThis as { __webappDb?: unknown }).__webappDb;
}

beforeEach(() => {
  clearGlobalDb();
  mocks.postgres.mockImplementation(() => mocks.client);
  mocks.drizzle.mockImplementation(() => mocks.instance);
  vi.stubEnv("DATABASE_URL", DATABASE_URL);
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  clearGlobalDb();
  vi.unstubAllEnvs();
});

describe("getDb", { timeout: 30_000 }, () => {
  it("opens one pooled client per process and hands back the same instance", async () => {
    const { getDb } = await loadDbModule();

    const first = getDb();
    const second = getDb();

    expect(first).toBe(second);
    expect(mocks.postgres).toHaveBeenCalledTimes(1);
    expect(mocks.drizzle).toHaveBeenCalledTimes(1);
  });

  it("passes the connection string and pooler-safe options to the driver", async () => {
    const { getDb } = await loadDbModule();
    getDb();

    expect(mocks.postgres).toHaveBeenCalledWith(
      DATABASE_URL,
      expect.objectContaining({
        max: 1,
        idle_timeout: 20,
        connect_timeout: 10,
        prepare: false,
      }),
    );
  });

  it("sizes the pool for production traffic", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const { getDb } = await loadDbModule();
    getDb();

    expect(mocks.postgres).toHaveBeenCalledWith(
      DATABASE_URL,
      expect.objectContaining({ max: 10, prepare: false }),
    );
  });

  it("wires the merged schema and snake_case casing into drizzle", async () => {
    const { getDb, schemaWithRelations } = await loadDbModule();
    getDb();

    expect(mocks.drizzle).toHaveBeenCalledWith(mocks.client, {
      schema: schemaWithRelations,
      casing: "snake_case",
    });
  });

  it("throws an actionable error when DATABASE_URL is missing", async () => {
    vi.stubEnv("DATABASE_URL", "");

    const { getDb } = await loadDbModule();

    expect(() => getDb()).toThrowError(/DATABASE_URL is not set/);
    expect(() => getDb()).toThrowError(/\.env\.example/);
    expect(mocks.postgres).not.toHaveBeenCalled();
  });

  it("reuses the client cached on globalThis so HMR cannot leak pools", async () => {
    const cached = { marker: "cached-instance" };
    (globalThis as { __webappDb?: unknown }).__webappDb = cached;

    const { getDb } = await loadDbModule();

    expect(getDb()).toBe(cached);
    expect(mocks.postgres).not.toHaveBeenCalled();
  });
});

describe("db proxy", { timeout: 30_000 }, () => {
  it("stays lazy until a property is read", async () => {
    const { db } = await loadDbModule();

    expect(mocks.postgres).not.toHaveBeenCalled();

    expect((db as unknown as { marker: string }).marker).toBe("drizzle-instance");
    expect(mocks.postgres).toHaveBeenCalledTimes(1);
  });

  it("binds methods to the client so `this` is the drizzle instance", async () => {
    const select = vi.fn(function (this: unknown, table: string) {
      return { self: this, table };
    });
    mocks.instance.select = select;

    const { db } = await loadDbModule();
    const result = (db as unknown as { select: (table: string) => unknown }).select("users");

    expect(result).toEqual({ self: mocks.instance, table: "users" });
    expect(select).toHaveBeenCalledWith("users");
  });

  it("forwards non-function properties untouched", async () => {
    mocks.instance.version = 7;

    const { db } = await loadDbModule();

    expect((db as unknown as { version: number }).version).toBe(7);
    expect(db).not.toBe(mocks.instance);
  });
});

describe("schema wiring", { timeout: 30_000 }, () => {
  it("merges every table and relation into the schema drizzle receives", async () => {
    const [{ schema, schemaWithRelations }, relationsModule] = await Promise.all([
      loadDbModule(),
      import("./relations"),
    ]);

    expect(schemaWithRelations.users).toBe(schema.users);
    expect(schemaWithRelations.projects).toBe(schema.projects);
    expect(schemaWithRelations.subscriptions).toBe(schema.subscriptions);
    expect(schemaWithRelations.usersRelations).toBe(relationsModule.usersRelations);
    expect(schemaWithRelations.projectsRelations).toBe(relationsModule.projectsRelations);
  });

  it("keeps the schema namespace export intact", async () => {
    const { schema, schemaWithRelations } = await loadDbModule();

    expect(Object.keys(schemaWithRelations)).toEqual(expect.arrayContaining(Object.keys(schema)));
  });
});
