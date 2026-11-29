import { describe, expect, it } from "vitest";

import worker from "../../src/index";
import { makeApp, makeEnv } from "./helpers";

interface ErrorEnvelope {
  error: { code: string; message: string; requestId: string; details?: unknown };
}

describe("service routes", () => {
  it("describes itself at the root", async () => {
    const { app } = makeApp();
    const response = await app.request("/", {}, makeEnv());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: "test-app", version: "0.1.0" });
  });

  it("answers /health without needing valid configuration", async () => {
    const { app } = makeApp();
    const response = await app.request("/health", {}, makeEnv({ API_TOKEN: undefined }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("reports ready when the configuration is valid", async () => {
    const { app } = makeApp();
    const response = await app.request("/ready", {}, makeEnv());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ready", app: "test-app" });
  });

  it("fails closed with 503 when the secret is missing, without naming the key", async () => {
    const { app, lines } = makeApp();
    const response = await app.request("/ready", {}, makeEnv({ API_TOKEN: undefined }));
    const body = await response.json<ErrorEnvelope>();

    expect(response.status).toBe(503);
    expect(body.error.code).toBe("configuration_error");
    expect(JSON.stringify(body)).not.toContain("API_TOKEN");
    // The key name is for operators, so it belongs in the log.
    expect(lines.some((line) => JSON.stringify(line).includes("API_TOKEN"))).toBe(true);
  });

  it("rejects a secret that is too short as misconfiguration", async () => {
    const { app } = makeApp();
    const response = await app.request("/ready", {}, makeEnv({ API_TOKEN: "short" }));
    expect(response.status).toBe(503);
  });

  it("returns the typed envelope for an unknown route", async () => {
    const { app } = makeApp();
    const response = await app.request("/nope", {}, makeEnv());
    const body = await response.json<ErrorEnvelope>();
    expect(response.status).toBe(404);
    expect(body.error.code).toBe("not_found");
  });

  it("does not leak internals for an unexpected exception", async () => {
    const { app, lines } = makeApp({
      list: () => Promise.reject(new Error("db password is hunter2")),
      get: () => Promise.resolve(null),
      create: () => Promise.reject(new Error("boom")),
      delete: () => Promise.resolve(false),
    });
    const response = await app.request("/v1/notes", {}, makeEnv());
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).not.toContain("hunter2");
    expect(JSON.parse(text)).toMatchObject({ error: { code: "internal_error" } });
    expect(lines.some((line) => line.message === "unhandled error")).toBe(true);
  });

  it("handles a non-Error throw as an internal error", async () => {
    const { app } = makeApp({
      // Deliberately not an Error: libraries do reject with strings, and the handler must cope.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      list: () => Promise.reject("just a string"),
      get: () => Promise.resolve(null),
      create: () => Promise.reject(new Error("unused")),
      delete: () => Promise.resolve(false),
    });
    const response = await app.request("/v1/notes", {}, makeEnv());
    expect(response.status).toBe(500);
  });
});

describe("request context", () => {
  it("echoes a well-formed x-request-id and logs the request once", async () => {
    const { app, lines } = makeApp();
    const response = await app.request(
      "/health",
      { headers: { "x-request-id": "abc-12345678" } },
      makeEnv(),
    );

    expect(response.headers.get("x-request-id")).toBe("abc-12345678");
    const completed = lines.filter((line) => line.message === "request");
    expect(completed).toHaveLength(1);
    expect(completed[0]).toMatchObject({
      requestId: "abc-12345678",
      method: "GET",
      path: "/health",
      status: 200,
    });
  });

  it("replaces a malformed x-request-id instead of trusting it", async () => {
    const { app } = makeApp();
    const response = await app.request(
      "/health",
      { headers: { "x-request-id": "bad id with spaces" } },
      makeEnv(),
    );
    const id = response.headers.get("x-request-id");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("includes the request id in error bodies", async () => {
    const { app } = makeApp();
    const response = await app.request(
      "/missing",
      { headers: { "x-request-id": "trace-0001" } },
      makeEnv(),
    );
    const body = await response.json<ErrorEnvelope>();
    expect(body.error.requestId).toBe("trace-0001");
  });

  it("sets security headers", async () => {
    const { app } = makeApp();
    const response = await app.request("/health", {}, makeEnv());
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("never logs the authorization header", async () => {
    const { app, lines } = makeApp();
    await app.request(
      "/v1/notes",
      { method: "POST", headers: { authorization: "Bearer super-secret-value" } },
      makeEnv(),
    );
    expect(JSON.stringify(lines)).not.toContain("super-secret-value");
  });

  it("falls back to the info level when LOG_LEVEL is invalid", async () => {
    const { app, lines } = makeApp();
    await app.request("/health", {}, makeEnv({ LOG_LEVEL: "verbose" }));
    expect(lines.some((line) => line.level === "info")).toBe(true);
  });
});

describe("worker entry point", () => {
  it("exports a fetch handler that serves the app", async () => {
    const response = await worker.request("/health", {}, makeEnv());
    expect(response.status).toBe(200);
  });
});
