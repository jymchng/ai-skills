import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createForeignKey,
  createTestIssuer,
  ISSUER,
  RESOURCE,
  type TestIssuer,
} from "../helpers/tokens";
import {
  makeAuthedApp,
  makeOpenApp,
  MCP_URL,
  mcpRequest,
  plainRequest,
  rpc,
} from "../helpers/http";
import { createFixedWindowLimiter } from "../../src/server/middleware/rate-limit";

let issuer: TestIssuer;
beforeAll(async () => {
  issuer = await createTestIssuer();
});

async function statusFor(request: Request, app = makeAuthedApp(issuer)): Promise<Response> {
  return app.fetch(request);
}

describe("bearer authentication", () => {
  it("answers a request with no token 401 and tells the client where to authenticate", async () => {
    const response = await statusFor(mcpRequest());
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain("invalid_token");
    expect(challenge).toContain(
      'resource_metadata="https://mcp.example.test/.well-known/oauth-protected-resource/mcp"',
    );
  });

  it.each([
    ["a malformed Authorization header", { authorization: "Token abc" }],
    ["an empty bearer value", { authorization: "Bearer " }],
    ["a non-JWT bearer value", { authorization: "Bearer not-a-jwt" }],
  ])("refuses %s", async (_label, headers) => {
    const response = await statusFor(mcpRequest({ headers }));
    expect(response.status).toBe(401);
  });

  it("refuses a token signed by a key the server does not trust", async () => {
    const token = await issuer.sign({ scope: "mcp", signWith: await createForeignKey() });
    expect((await statusFor(mcpRequest({ token }))).status).toBe(401);
  });

  it("refuses an expired token", async () => {
    const token = await issuer.sign({ scope: "mcp", expiresInSeconds: -3600 });
    expect((await statusFor(mcpRequest({ token }))).status).toBe(401);
  });

  it("refuses a token with no expiry claim", async () => {
    const token = await issuer.sign({ scope: "mcp", omitExpiry: true });
    expect((await statusFor(mcpRequest({ token }))).status).toBe(401);
  });

  it("refuses a token issued for a different audience, even with a valid signature", async () => {
    const token = await issuer.sign({ scope: "mcp", audience: "https://billing.example.test/api" });
    expect((await statusFor(mcpRequest({ token }))).status).toBe(401);
  });

  it("refuses a token from a different issuer", async () => {
    const token = await issuer.sign({ scope: "mcp", issuer: "https://evil.example.test" });
    expect((await statusFor(mcpRequest({ token }))).status).toBe(401);
  });

  it("answers 403 insufficient_scope when the token lacks a required scope", async () => {
    const token = await issuer.sign({ scope: "notes:read" });
    const response = await statusFor(mcpRequest({ token }));
    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toContain("insufficient_scope");
  });

  it("accepts a valid token", async () => {
    const token = await issuer.sign({ scope: "mcp" });
    const response = await statusFor(mcpRequest({ token }));
    expect(response.status).toBe(200);
  });

  it("never echoes the presented token back in an error body", async () => {
    const token = await issuer.sign({ scope: "mcp", expiresInSeconds: -3600 });
    const response = await statusFor(mcpRequest({ token }));
    expect(await response.text()).not.toContain(token);
  });
});

describe("per-tool scopes", () => {
  const call = (name: string, args: object) => rpc("tools/call", { name, arguments: args });

  it("lets a read-only caller read but refuses create_note with 403 insufficient_scope", async () => {
    const token = await issuer.sign({ scope: "mcp" });
    const app = makeAuthedApp(issuer);
    const read = await app.fetch(mcpRequest({ token, body: call("server_status", {}) }));
    expect(read.status).toBe(200);
    const write = await app.fetch(
      mcpRequest({ token, body: call("create_note", { title: "t", body: "b" }) }),
    );
    expect(write.status).toBe(403);
    const challenge = write.headers.get("www-authenticate") ?? "";
    expect(challenge).toContain("insufficient_scope");
    expect(challenge).toContain("notes:write");
  });

  it("refuses delete_note without the write scope", async () => {
    const token = await issuer.sign({ scope: "mcp" });
    const response = await makeAuthedApp(issuer).fetch(
      mcpRequest({
        token,
        body: call("delete_note", { id: "00000000-0000-4000-8000-000000000001" }),
      }),
    );
    expect(response.status).toBe(403);
  });

  it("allows create_note once the token carries notes:write", async () => {
    const token = await issuer.sign({ scope: "mcp notes:write" });
    const response = await makeAuthedApp(issuer).fetch(
      mcpRequest({ token, body: call("create_note", { title: "t", body: "b" }) }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('"title":"t"');
  });
});

describe("protected resource metadata", () => {
  it("is public, names the issuer, and lists the supported scopes", async () => {
    const response = await makeAuthedApp(issuer).fetch(
      plainRequest("http://mcp.example.test/.well-known/oauth-protected-resource/mcp"),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      resource: RESOURCE,
      authorization_servers: [ISSUER],
      scopes_supported: ["mcp", "notes:write"],
    });
  });

  it("only answers GET", async () => {
    const response = await makeAuthedApp(issuer).fetch(
      plainRequest("http://mcp.example.test/.well-known/oauth-protected-resource/mcp", {
        method: "POST",
      }),
    );
    expect(response.status).toBe(405);
  });
});

describe("Host and Origin validation (DNS rebinding)", () => {
  it("refuses a request whose Host header is not allow-listed, before authentication", async () => {
    const token = await issuer.sign({ scope: "mcp" });
    const response = await makeAuthedApp(issuer).fetch(
      mcpRequest({
        token,
        url: "http://attacker.example/mcp",
        headers: { host: "attacker.example" },
      }),
    );
    expect(response.status).toBe(403);
  });

  it("refuses a browser Origin that is not allow-listed", async () => {
    const token = await issuer.sign({ scope: "mcp" });
    const response = await makeAuthedApp(issuer).fetch(
      mcpRequest({ token, headers: { origin: "https://evil.example" } }),
    );
    expect(response.status).toBe(403);
  });

  it("accepts an allow-listed Origin", async () => {
    const token = await issuer.sign({ scope: "mcp" });
    const response = await makeAuthedApp(issuer).fetch(
      mcpRequest({ token, headers: { origin: "https://mcp.example.test" } }),
    );
    expect(response.status).toBe(200);
  });

  it("refuses the literal `null` origin that sandboxed pages send", async () => {
    const response = await makeOpenApp().fetch(mcpRequest({ headers: { origin: "null" } }));
    expect(response.status).toBe(403);
  });
});

describe("resource limits", () => {
  it("answers an oversized body 413 without running anything", async () => {
    const app = makeOpenApp({ maxRequestBytes: 2_048 });
    const response = await app.fetch(
      mcpRequest({ body: JSON.stringify({ pad: "x".repeat(10_000) }) }),
    );
    expect(response.status).toBe(413);
  });

  it("rate-limits per caller and says when to retry", async () => {
    const token = await issuer.sign({ scope: "mcp" });
    const app = makeAuthedApp(issuer, {
      rateLimiter: createFixedWindowLimiter({ limit: 2, windowMs: 60_000 }),
    });
    expect((await app.fetch(mcpRequest({ token }))).status).toBe(200);
    expect((await app.fetch(mcpRequest({ token }))).status).toBe(200);
    const limited = await app.fetch(mcpRequest({ token }));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);

    // A different caller is not affected by this one's quota.
    const other = await issuer.sign({ scope: "mcp", claims: { client_id: "someone-else" } });
    expect((await app.fetch(mcpRequest({ token: other }))).status).toBe(200);
  });

  /** A server with one tool that never answers and ignores cancellation. */
  const hangingServer = async () => {
    const { McpServer } = await import("@modelcontextprotocol/server");
    return () => {
      const server = new McpServer({ name: "slow", version: "0.0.0" });
      server.registerTool(
        "hang",
        { description: "never answers" },
        () => new Promise(() => undefined),
      );
      return server;
    };
  };

  it("answers 504 to a client whose request outlives the deadline", async () => {
    const app = makeOpenApp({ requestTimeoutMs: 200, createServer: await hangingServer() });
    // A 2026-07-28 client: the response is a single JSON body, so the deadline can still
    // turn it into a clean 504.
    const client = new Client(
      { name: "t", version: "1" },
      { versionNegotiation: { mode: "auto" } },
    );
    await client.connect(
      new StreamableHTTPClientTransport(new URL(MCP_URL), {
        fetch: (url, init) => app.fetch(plainRequest(String(url), init)),
      }),
    );
    const error = await client.callTool({ name: "hang", arguments: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).toMatch(/504|timed out/i);
    await client.close();
  });

  it("cuts off a response that has started streaming once the deadline passes", async () => {
    const app = makeOpenApp({ requestTimeoutMs: 200, createServer: await hangingServer() });
    const started = Date.now();
    const response = await app.fetch(
      mcpRequest({ body: rpc("tools/call", { name: "hang", arguments: {} }) }),
    );
    // 2025-era clients get an event stream immediately; whatever the status, the body
    // must end (or error) shortly after the deadline instead of hanging forever.
    await response.text().catch(() => undefined);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe("routing", () => {
  it("serves /health without Host validation so platform probes work", async () => {
    const response = await makeAuthedApp(issuer).fetch(plainRequest("http://10.1.2.3:3000/health"));
    expect(response.status).toBe(200);
  });

  it("answers unknown paths 404 and does not run the auth gate for them", async () => {
    const response = await makeAuthedApp(issuer).fetch(
      plainRequest("http://mcp.example.test/admin"),
    );
    expect(response.status).toBe(404);
  });

  it("turns an unexpected failure into a generic 500 with no detail", async () => {
    const app = makeOpenApp({
      createServer: () => {
        throw new Error("secret connection string postgres://u:p@h/db");
      },
    });
    const response = await app.fetch(mcpRequest());
    const text = await response.text();
    expect(text).not.toContain("postgres://");
    expect(text).not.toContain("secret");
  });
});
