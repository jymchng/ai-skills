import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { exportJWK } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runHttp, startHttp } from "../../src/bootstrap/run-http";
import { loadHttpEnv } from "../../src/config/env";
import type { RunningServer } from "../../src/server/transports/node-server";
import { silentLogger } from "../helpers/fixtures";
import { createTestIssuer, ISSUER, RESOURCE, type TestIssuer } from "../helpers/tokens";

let issuer: TestIssuer;
let jwksServer: Server;
let jwksUri: string;
const running: RunningServer[] = [];
const clients: Client[] = [];

beforeAll(async () => {
  issuer = await createTestIssuer();
  const jwk = { ...(await exportJWK(issuer.publicKey)), alg: "ES256", use: "sig" };
  jwksServer = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((resolve) => jwksServer.listen(0, "127.0.0.1", resolve));
  jwksUri = `http://127.0.0.1:${String((jwksServer.address() as AddressInfo).port)}/jwks.json`;
  return async () => {
    await new Promise<void>((resolve) =>
      jwksServer.close(() => {
        resolve();
      }),
    );
  };
});

afterEach(async () => {
  for (const client of clients.splice(0)) await client.close().catch(() => undefined);
  for (const server of running.splice(0)) await server.close(500);
});

async function start(env: Record<string, string>): Promise<RunningServer> {
  const server = await startHttp(
    loadHttpEnv({ HOST: "127.0.0.1", PORT: "0", LOG_LEVEL: "silent", ...env }),
    silentLogger,
  );
  running.push(server);
  return server;
}

async function connect(server: RunningServer, token?: string): Promise<Client> {
  const client = new Client(
    { name: "http-test", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${String(server.port)}/mcp`), {
      ...(token === undefined ? {} : { authProvider: { token: () => Promise.resolve(token) } }),
    }),
  );
  return client;
}

describe("HTTP server — no authentication (loopback)", () => {
  it("serves MCP, health and 404s over a real socket", async () => {
    const server = await start({ AUTH_MODE: "none" });
    const client = await connect(server);
    const status = await client.callTool({ name: "server_status", arguments: {} });
    expect(status.structuredContent).toMatchObject({ status: "ok" });

    const base = `http://127.0.0.1:${String(server.port)}`;
    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok" });
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    expect((await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).status).toBe(404);
  });

  it("stops accepting connections after close()", async () => {
    const server = await start({ AUTH_MODE: "none" });
    const url = `http://127.0.0.1:${String(server.port)}/health`;
    expect((await fetch(url)).status).toBe(200);
    await server.close(500);
    await expect(fetch(url)).rejects.toThrow();
  });

  it("applies the per-minute rate limit to MCP traffic but never to /health", async () => {
    const server = await start({ AUTH_MODE: "none", RATE_LIMIT_PER_MINUTE: "2" });
    const url = `http://127.0.0.1:${String(server.port)}`;
    const post = () =>
      fetch(`${url}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      });
    expect((await post()).status).not.toBe(429);
    expect((await post()).status).not.toBe(429);
    const limited = await post();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    for (let i = 0; i < 5; i += 1) expect((await fetch(`${url}/health`)).status).toBe(200);
  });
});

describe("HTTP server — bearer tokens verified against a remote JWKS", () => {
  const env = () => ({
    AUTH_MODE: "jwt",
    JWT_ISSUER: ISSUER,
    JWKS_URI: jwksUri,
    PUBLIC_URL: RESOURCE,
  });

  it("serves a caller holding a valid token and refuses one without", async () => {
    const server = await start(env());
    const url = `http://127.0.0.1:${String(server.port)}/mcp`;

    const anonymous = await fetch(url, { method: "POST", body: "{}" });
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("www-authenticate")).toContain("resource_metadata=");

    const token = await issuer.sign({ scope: "mcp notes:write" });
    const client = await connect(server, token);
    const created = await client.callTool({
      name: "create_note",
      arguments: { title: "authed", body: "hello" },
    });
    expect(created.isError).toBeFalsy();
  });

  it("publishes protected-resource metadata pointing at the issuer", async () => {
    const server = await start(env());
    const response = await fetch(
      `http://127.0.0.1:${String(server.port)}/.well-known/oauth-protected-resource/mcp`,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      resource: RESOURCE,
      authorization_servers: [ISSUER],
      bearer_methods_supported: ["header"],
    });
  });
});

describe("runHttp", () => {
  function fakeProcess() {
    const handlers = new Map<string, () => void>();
    const stderr = new PassThrough();
    const written: string[] = [];
    stderr.on("data", (chunk: Buffer) => written.push(chunk.toString("utf8")));
    const exit = vi.fn();
    return {
      proc: {
        stderr,
        once: (event: "SIGINT" | "SIGTERM", listener: () => void) => handlers.set(event, listener),
        exit,
      },
      handlers,
      written,
      exit,
    };
  }

  it("starts, then shuts down gracefully on SIGTERM and exits 0", async () => {
    const { proc, handlers, exit } = fakeProcess();
    const server = await runHttp({ HOST: "127.0.0.1", PORT: "0", LOG_LEVEL: "silent" }, proc);
    expect(server).toBeDefined();
    const url = `http://127.0.0.1:${String(server?.port)}/health`;
    expect((await fetch(url)).status).toBe(200);

    handlers.get("SIGTERM")?.();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(0);
    });
    await expect(fetch(url)).rejects.toThrow();
  });

  it("shuts down on SIGINT as well", async () => {
    const { proc, handlers, exit } = fakeProcess();
    await runHttp({ HOST: "127.0.0.1", PORT: "0", LOG_LEVEL: "silent" }, proc);
    handlers.get("SIGINT")?.();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(0);
    });
  });

  it("reports invalid configuration on stderr and exits 1 without starting", async () => {
    const { proc, written, exit } = fakeProcess();
    const server = await runHttp({ AUTH_MODE: "jwt" }, proc);
    expect(server).toBeUndefined();
    expect(exit).toHaveBeenCalledWith(1);
    expect(written.join("")).toContain("JWT_ISSUER is required");
  });

  it("refuses to start a second server on a port that is taken", async () => {
    const first = await start({ AUTH_MODE: "none" });
    const { proc } = fakeProcess();
    await expect(
      runHttp({ HOST: "127.0.0.1", PORT: String(first.port), LOG_LEVEL: "silent" }, proc),
    ).rejects.toThrow(/EADDRINUSE/);
  });
});
