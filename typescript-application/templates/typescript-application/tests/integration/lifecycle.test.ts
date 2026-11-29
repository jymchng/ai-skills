import { afterEach, describe, expect, it } from "vitest";

import { createApplication, type Application } from "../../src/bootstrap/application";
import { createLogger } from "../../src/observability/logger";
import { testEnv } from "../fixtures/test-env";
import { testDatabaseUrl } from "./helpers";

const started: Application[] = [];

async function application(databaseUrl: string): Promise<Application> {
  const env = testEnv({ DATABASE_URL: databaseUrl, HOST: "127.0.0.1", PORT: "0" });
  const created = await createApplication(env, createLogger(env));
  started.push(created);
  return created;
}

afterEach(async () => {
  await Promise.all(started.splice(0).map((created) => created.stop()));
});

describe("application lifecycle", () => {
  it("listens on a real socket, serves requests, and stops cleanly", async () => {
    const running = await application(testDatabaseUrl());
    const address = await running.start();

    const health = await fetch(`${address}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: "ok" });

    const ready = await fetch(`${address}/ready`);
    expect(ready.status).toBe(200);

    await running.stop();
    await expect(fetch(`${address}/health`)).rejects.toThrow();
  });

  it("stop() is idempotent", async () => {
    const running = await application(testDatabaseUrl());
    await running.start();

    await running.stop();
    await expect(running.stop()).resolves.toBeUndefined();
  });

  it("reports not-ready (but alive) when the database is unreachable", async () => {
    // Port 1 refuses connections immediately; the pool is lazy, so the app still boots.
    const running = await application("postgres://app:app@127.0.0.1:1/app");
    const address = await running.start();

    expect((await fetch(`${address}/health`)).status).toBe(200);

    const ready = await fetch(`${address}/ready`);
    expect(ready.status).toBe(503);
    expect(await ready.json()).toMatchObject({
      error: { code: "DEPENDENCY_UNAVAILABLE" },
    });
  });

  it("answers data requests with a generic 500 when the database is unreachable", async () => {
    const running = await application("postgres://app:app@127.0.0.1:1/app");
    const response = await running.app.inject({ method: "GET", url: "/api/v1/projects" });
    const text = response.body;

    expect(response.statusCode).toBe(500);
    expect(text).toContain("INTERNAL_ERROR");
    expect(text).not.toContain("ECONNREFUSED");
    expect(text).not.toContain("127.0.0.1");
  });
});
