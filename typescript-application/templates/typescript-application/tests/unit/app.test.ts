import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { appConfigFromEnv } from "../../src/app";
import { DependencyUnavailableError } from "../../src/errors/app-error";
import type { ProjectService } from "../../src/modules/projects";
import { buildTestApp } from "../fixtures/app";
import { testEnv } from "../fixtures/test-env";

const openApps: FastifyInstance[] = [];

async function app(
  options: Parameters<typeof buildTestApp>[0] = {},
): Promise<FastifyInstance> {
  const { app: instance } = await buildTestApp(options);
  openApps.push(instance);
  return instance;
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((instance) => instance.close()));
});

describe("health endpoints", () => {
  it("/health reports liveness without touching any dependency", async () => {
    const instance = await app({
      healthChecks: { database: () => Promise.reject(new Error("database is down")) },
    });
    const response = await instance.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok" });
  });

  it("/ready is 200 when the database answers", async () => {
    const response = await (await app()).inject({ method: "GET", url: "/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ready", checks: { database: "up" } });
  });

  it("/ready is 503 with the standard envelope when the database is down", async () => {
    const instance = await app({
      healthChecks: {
        database: () => Promise.reject(new Error("connect ECONNREFUSED 10.0.0.5:5432")),
      },
    });
    const response = await instance.inject({ method: "GET", url: "/ready" });
    const body = response.json<{ error: { code: string; message: string } }>();

    expect(response.statusCode).toBe(503);
    expect(body.error.code).toBe("DEPENDENCY_UNAVAILABLE");
    // The driver's message names an internal address and must not reach the client.
    expect(response.body).not.toContain("10.0.0.5");
  });
});

describe("error handling", () => {
  const failing = (error: Error): ProjectService => ({
    create: () => Promise.reject(error),
    get: () => Promise.reject(error),
    update: () => Promise.reject(error),
    remove: () => Promise.reject(error),
    list: () => Promise.reject(error),
  });

  it("turns an unexpected error into a generic 500 with no internals", async () => {
    const instance = await app({
      projectService: failing(
        new Error('relation "projects" does not exist at db.internal'),
      ),
    });
    const response = await instance.inject({ method: "GET", url: "/api/v1/projects" });
    const body = response.json<{
      error: { code: string; message: string; requestId: string };
    }>();

    expect(response.statusCode).toBe(500);
    expect(body.error).toMatchObject({
      code: "INTERNAL_ERROR",
      message: "Internal server error.",
    });
    expect(response.body).not.toContain("relation");
    expect(response.body).not.toContain("db.internal");
    expect(response.body).not.toContain("stack");
  });

  it("maps a thrown AppError to its status and code", async () => {
    const instance = await app({
      projectService: failing(new DependencyUnavailableError("Upstream is down.")),
    });
    const response = await instance.inject({ method: "GET", url: "/api/v1/projects" });

    expect(response.statusCode).toBe(503);
    expect(response.json<{ error: { code: string } }>().error.code).toBe(
      "DEPENDENCY_UNAVAILABLE",
    );
  });

  it("turns a response that violates its schema into a generic 500", async () => {
    const instance = await app({
      projectService: {
        ...failing(new Error("unused")),
        list: () =>
          Promise.resolve({ items: [{ id: "not-a-project" }], next: null } as never),
      },
    });
    const response = await instance.inject({ method: "GET", url: "/api/v1/projects" });

    expect(response.statusCode).toBe(500);
    expect(response.json<{ error: { code: string } }>().error.code).toBe(
      "INTERNAL_ERROR",
    );
  });

  it("answers unknown routes with the standard 404 envelope", async () => {
    const response = await (await app()).inject({ method: "GET", url: "/nope?x=1" });
    const body = response.json<{ error: { code: string; requestId: string } }>();

    expect(response.statusCode).toBe(404);
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.error.requestId).toBeTruthy();
  });
});

describe("request ids", () => {
  it("generates an id, returns it in a header and puts the same id in error bodies", async () => {
    const response = await (await app()).inject({ method: "GET", url: "/nope" });
    const header = response.headers["x-request-id"];

    expect(typeof header).toBe("string");
    expect(response.json<{ error: { requestId: string } }>().error.requestId).toBe(
      header,
    );
  });

  it("reuses a well-formed upstream id", async () => {
    const response = await (
      await app()
    ).inject({
      method: "GET",
      url: "/health",
      headers: { "x-request-id": "edge-proxy.42_abc" },
    });
    expect(response.headers["x-request-id"]).toBe("edge-proxy.42_abc");
  });

  it("replaces an upstream id that could forge or inject log content", async () => {
    const response = await (
      await app()
    ).inject({
      method: "GET",
      url: "/health",
      headers: { "x-request-id": 'abc"}\n{"level":60,"msg":"forged' },
    });
    expect(response.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("security headers and documentation", () => {
  it("sends the standard hardening headers", async () => {
    const response = await (await app()).inject({ method: "GET", url: "/health" });

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBeDefined();
    expect(response.headers["strict-transport-security"]).toBeDefined();
  });

  it("serves an OpenAPI 3.1 document describing the project routes", async () => {
    const response = await (await app()).inject({ method: "GET", url: "/openapi.json" });
    const document = response.json<{ openapi: string; paths: Record<string, unknown> }>();

    expect(response.statusCode).toBe(200);
    expect(document.openapi).toBe("3.1.0");
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining(["/api/v1/projects", "/api/v1/projects/{id}"]),
    );
    expect(Object.keys(document.paths)).not.toContain("/health");
  });

  it("does not serve the document when OpenAPI is disabled", async () => {
    const response = await (
      await app({ config: { openapiEnabled: false } })
    ).inject({
      method: "GET",
      url: "/openapi.json",
    });
    expect(response.statusCode).toBe(404);
  });
});

describe("appConfigFromEnv", () => {
  it("maps validated environment values onto the app configuration", () => {
    expect(
      appConfigFromEnv(
        testEnv({
          REQUEST_TIMEOUT_MS: "1234",
          BODY_LIMIT_BYTES: "2048",
          TRUST_PROXY: "true",
        }),
      ),
    ).toEqual({
      requestTimeoutMs: 1234,
      bodyLimitBytes: 2048,
      trustProxy: true,
      openapiEnabled: true,
    });
  });
});
