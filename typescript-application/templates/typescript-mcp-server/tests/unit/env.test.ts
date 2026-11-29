import { describe, expect, it } from "vitest";
import { ConfigError, isLoopbackHost, loadHttpEnv, loadStdioEnv } from "../../src/config/env";

describe("loadHttpEnv", () => {
  it("applies safe defaults", () => {
    const env = loadHttpEnv({});
    expect(env).toMatchObject({
      NODE_ENV: "development",
      LOG_LEVEL: "info",
      HOST: "127.0.0.1",
      PORT: 3000,
      AUTH_MODE: "none",
      MAX_REQUEST_BYTES: 1_048_576,
      REQUEST_TIMEOUT_MS: 30_000,
      RATE_LIMIT_PER_MINUTE: 120,
    });
    expect(env.ALLOWED_HOSTS).toEqual(["localhost", "127.0.0.1", "[::1]"]);
    expect(env.ALLOWED_ORIGINS).toEqual([]);
    expect(env.REQUIRED_SCOPES).toEqual(["mcp"]);
  });

  it("coerces numbers and splits comma lists, trimming blanks", () => {
    const env = loadHttpEnv({
      PORT: "8080",
      ALLOWED_HOSTS: " a.example , b.example,,",
      ALLOWED_ORIGINS: "app.example",
    });
    expect(env.PORT).toBe(8080);
    expect(env.ALLOWED_HOSTS).toEqual(["a.example", "b.example"]);
    expect(env.ALLOWED_ORIGINS).toEqual(["app.example"]);
  });

  it("treats a blank value like an unset one", () => {
    const env = loadHttpEnv({ PUBLIC_URL: "", JWT_ISSUER: "", ALLOWED_HOSTS: "" });
    expect(env.PUBLIC_URL).toBeUndefined();
    expect(env.ALLOWED_HOSTS).toEqual(["localhost", "127.0.0.1", "[::1]"]);
  });

  it("requires issuer, JWKS and public URL in jwt mode", () => {
    expect(() => loadHttpEnv({ AUTH_MODE: "jwt" })).toThrow(/JWT_ISSUER is required/);
    expect(() =>
      loadHttpEnv({
        AUTH_MODE: "jwt",
        JWT_ISSUER: "https://auth.example",
        JWKS_URI: "https://auth.example/jwks.json",
      }),
    ).toThrow(/PUBLIC_URL is required/);
  });

  it("accepts a complete jwt configuration on a public bind", () => {
    const env = loadHttpEnv({
      AUTH_MODE: "jwt",
      HOST: "0.0.0.0",
      JWT_ISSUER: "https://auth.example",
      JWKS_URI: "https://auth.example/jwks.json",
      PUBLIC_URL: "https://mcp.example/mcp",
      REQUIRED_SCOPES: "mcp,notes:read",
    });
    expect(env.AUTH_MODE).toBe("jwt");
    expect(env.REQUIRED_SCOPES).toEqual(["mcp", "notes:read"]);
  });

  it("refuses an unauthenticated server on a non-loopback interface", () => {
    expect(() => loadHttpEnv({ HOST: "0.0.0.0" })).toThrow(/loopback/);
  });

  it("rejects out-of-range and malformed values", () => {
    expect(() => loadHttpEnv({ PORT: "70000" })).toThrow(ConfigError);
    expect(() => loadHttpEnv({ LOG_LEVEL: "verbose" })).toThrow(ConfigError);
    expect(() => loadHttpEnv({ PUBLIC_URL: "not a url" })).toThrow(ConfigError);
  });

  it("names the variable in the error but never echoes its value", () => {
    const secret = "super-secret-value-123";
    let message = "";
    try {
      loadHttpEnv({ JWKS_URI: secret, AUTH_MODE: "jwt" });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("JWKS_URI");
    expect(message).not.toContain(secret);
  });
});

describe("loadStdioEnv", () => {
  it("needs no network settings", () => {
    expect(loadStdioEnv({})).toEqual({ NODE_ENV: "development", LOG_LEVEL: "info" });
  });

  it("ignores HTTP-only variables that would fail the HTTP schema", () => {
    expect(loadStdioEnv({ HOST: "0.0.0.0", AUTH_MODE: "jwt", LOG_LEVEL: "debug" }).LOG_LEVEL).toBe(
      "debug",
    );
  });

  it("still validates what it does read", () => {
    expect(() => loadStdioEnv({ NODE_ENV: "staging" })).toThrow(ConfigError);
  });
});

describe("isLoopbackHost", () => {
  it.each(["127.0.0.1", "localhost", "::1", "[::1]"])("treats %s as loopback", (host) => {
    expect(isLoopbackHost(host)).toBe(true);
  });
  it.each(["0.0.0.0", "10.0.0.5", "example.com"])("treats %s as non-loopback", (host) => {
    expect(isLoopbackHost(host)).toBe(false);
  });
});
