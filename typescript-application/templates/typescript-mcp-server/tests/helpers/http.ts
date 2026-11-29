import { createHttpApp, type HttpApp, type HttpAppOptions } from "../../src/server/transports/http";
import { createJwtVerifier } from "../../src/server/auth/jwt-verifier";
import { makeDeps } from "./fixtures";
import { ISSUER, RESOURCE, type TestIssuer } from "./tokens";

export const MCP_URL = "http://mcp.example.test/mcp";

export type AppOverrides = Partial<Omit<HttpAppOptions, "deps">>;

/** An authenticated app: tokens from `issuer` are accepted for `RESOURCE`. */
export function makeAuthedApp(issuer: TestIssuer, overrides: AppOverrides = {}): HttpApp {
  return createHttpApp({
    deps: makeDeps(),
    auth: {
      mode: "jwt",
      verifier: createJwtVerifier({ key: issuer.publicKey, issuer: ISSUER, audience: RESOURCE }),
      resourceUrl: new URL(RESOURCE),
      issuer: ISSUER,
      requiredScopes: ["mcp"],
    },
    allowedHosts: ["mcp.example.test", "localhost"],
    maxRequestBytes: 64 * 1024,
    requestTimeoutMs: 5_000,
    ...overrides,
  });
}

export function makeOpenApp(overrides: AppOverrides = {}): HttpApp {
  return createHttpApp({
    deps: makeDeps(),
    auth: { mode: "none" },
    allowedHosts: ["mcp.example.test", "localhost"],
    maxRequestBytes: 64 * 1024,
    requestTimeoutMs: 5_000,
    ...overrides,
  });
}

export interface RpcOptions {
  readonly token?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly url?: string;
}

export function rpc(method: string, params: unknown, id = 1): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, params });
}

/**
 * A request as the Node adapter would deliver it: the Host header is present because
 * a real HTTP/1.1 request always carries one. `new Request(url)` does not set it.
 */
export function plainRequest(url: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  if (!headers.has("host")) headers.set("host", new URL(url).host);
  return new Request(url, { ...init, headers });
}

/** A raw MCP POST, so tests control exactly which headers and bytes are sent. */
export function mcpRequest(options: RpcOptions = {}): Request {
  return plainRequest(options.url ?? MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }),
      ...options.headers,
    },
    body: options.body ?? rpc("tools/list", {}),
  });
}
