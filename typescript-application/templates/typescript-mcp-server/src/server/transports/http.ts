import {
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  hostHeaderValidationResponse,
  originValidationResponse,
  requireBearerAuth,
  type AuthInfo,
  type McpServer,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { createServer as createMcpServer } from "../create-server";
import type { RateLimiter } from "../middleware/rate-limit";
import { WRITE_SCOPE } from "../tools/create-note";

export type HttpAuthOptions =
  | { readonly mode: "none" }
  | {
      readonly mode: "jwt";
      readonly verifier: OAuthTokenVerifier;
      /** Public URL of the MCP endpoint: the OAuth resource identifier tokens must be issued for. */
      readonly resourceUrl: URL;
      /** Issuer advertised in the protected-resource metadata so clients can find the authorization server. */
      readonly issuer: string;
      /** Scopes every request must carry. Per-tool scopes are enforced separately by the tools. */
      readonly requiredScopes: readonly string[];
    };

export interface HttpAppOptions {
  readonly deps: AppDependencies;
  readonly auth: HttpAuthOptions;
  /** Host header names (no ports) the endpoint answers to: DNS-rebinding protection. */
  readonly allowedHosts: readonly string[];
  /** Origin host names allowed to call from a browser. Defaults to `allowedHosts`. */
  readonly allowedOrigins?: readonly string[];
  readonly maxRequestBytes: number;
  /** Deadline for one POST exchange, end to end; the request signal aborts when it elapses. */
  readonly requestTimeoutMs: number;
  readonly rateLimiter?: RateLimiter;
  /** Defaults to `/mcp`. */
  readonly path?: string;
  /** Test seam: swap the server factory. */
  readonly createServer?: (deps: AppDependencies) => McpServer;
}

/** A web-standard app: `fetch(Request) => Response`, mountable on any runtime. */
export interface HttpApp {
  fetch(request: Request): Promise<Response>;
  close(): Promise<void>;
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** JSON-RPC shaped error, so MCP clients that parse the body see a protocol error. */
function rpcError(
  status: number,
  code: number,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return json({ jsonrpc: "2.0", error: { code, message }, id: null }, status, headers);
}

/**
 * Composes the HTTP entry in a fixed, reviewable order:
 *
 *   route → Host check → Origin check → bearer auth → rate limit → timeout → MCP handler
 *
 * The SDK's handler deliberately trusts its caller (it validates no Host, Origin or
 * token), so every check that protects the endpoint lives here, in front of it.
 */
export function createHttpApp(options: HttpAppOptions): HttpApp {
  const { deps, auth } = options;
  const mcpPath = options.path ?? "/mcp";
  const allowedHosts = [...options.allowedHosts];
  const allowedOrigins = [...(options.allowedOrigins ?? options.allowedHosts)];
  const buildServer = options.createServer ?? createMcpServer;

  const handler = createMcpHandler(() => buildServer(deps), {
    maxRequestBodySize: options.maxRequestBytes,
    onerror: (error) => deps.logger.warn({ err: error }, "mcp handler error"),
  });

  const metadataUrl =
    auth.mode === "jwt" ? getOAuthProtectedResourceMetadataUrl(auth.resourceUrl) : undefined;
  const metadataPath = metadataUrl === undefined ? undefined : new URL(metadataUrl).pathname;
  const gate =
    auth.mode === "jwt"
      ? requireBearerAuth({
          verifier: auth.verifier,
          requiredScopes: [...auth.requiredScopes],
          resourceMetadataUrl: metadataUrl ?? "",
          expectedResource: auth.resourceUrl,
        })
      : undefined;

  /**
   * Runs one MCP exchange under a deadline.
   *
   * The deadline covers the whole exchange, not just the response headers: the SDK may
   * answer a POST with an event stream straight away and keep it open while the tool
   * runs, so a header-only timeout would never fire for a hung tool. When it elapses
   * the request signal aborts (handlers see `ctx.mcpReq.signal`), a response that has
   * not started becomes `504`, and one already streaming is cut off.
   *
   * GET requests open long-lived `subscriptions/listen` streams and are exempt.
   */
  async function serveMcp(request: Request, authInfo: AuthInfo | undefined): Promise<Response> {
    const handlerOptions = authInfo === undefined ? {} : { authInfo };
    if (request.method !== "POST") return handler.fetch(request, handlerOptions);

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error("request timed out"));
    }, options.requestTimeoutMs);
    const timedOut = new Promise<Response>((resolve) => {
      controller.signal.addEventListener(
        "abort",
        () => {
          resolve(rpcError(504, -32603, "The request timed out."));
        },
        { once: true },
      );
    });

    try {
      const guarded = new Request(request, {
        signal: AbortSignal.any([request.signal, controller.signal]),
      });
      const response = await Promise.race([handler.fetch(guarded, handlerOptions), timedOut]);
      if (response.body === null || controller.signal.aborted) {
        clearTimeout(timer);
        return response;
      }
      // Keep the deadline running until the body has been delivered.
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
      response.body
        .pipeTo(writable, { signal: controller.signal })
        .catch(() => undefined)
        .finally(() => {
          clearTimeout(timer);
        });
      return new Response(readable, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } catch (error) {
      clearTimeout(timer);
      throw error;
    }
  }

  return {
    async fetch(request) {
      const started = Date.now();
      const url = new URL(request.url);

      // Liveness needs no Host check: platform probes use the pod IP, and the body reveals nothing.
      if (url.pathname === "/health" && request.method === "GET") {
        return json({ status: "ok" }, 200);
      }

      const hostRejection = hostHeaderValidationResponse(request, allowedHosts);
      if (hostRejection !== undefined) return hostRejection;

      if (metadataPath !== undefined && auth.mode === "jwt" && url.pathname === metadataPath) {
        if (request.method !== "GET")
          return json({ error: "method_not_allowed" }, 405, { allow: "GET" });
        return json(
          {
            resource: auth.resourceUrl.href,
            authorization_servers: [auth.issuer],
            scopes_supported: [...new Set([...auth.requiredScopes, WRITE_SCOPE])],
            bearer_methods_supported: ["header"],
            resource_name: deps.info.name,
          },
          200,
          { "cache-control": "public, max-age=300" },
        );
      }

      if (url.pathname !== mcpPath) return json({ error: "not_found" }, 404);

      const originRejection = originValidationResponse(request, allowedOrigins);
      if (originRejection !== undefined) return originRejection;

      let authInfo: AuthInfo | undefined;
      if (gate !== undefined) {
        const result = await gate(request);
        if (result instanceof Response) return result;
        authInfo = result;
      }

      if (options.rateLimiter !== undefined) {
        const decision = options.rateLimiter.check(authInfo?.clientId ?? "anonymous");
        if (!decision.allowed) {
          return rpcError(429, -32000, "Too many requests.", {
            "retry-after": String(decision.retryAfterSeconds),
          });
        }
      }

      try {
        const response = await serveMcp(request, authInfo);
        deps.logger.debug(
          {
            method: request.method,
            path: url.pathname,
            status: response.status,
            clientId: authInfo?.clientId,
            durationMs: Date.now() - started,
          },
          "mcp request",
        );
        return response;
      } catch (error) {
        deps.logger.error({ err: error }, "unhandled error serving MCP request");
        return rpcError(500, -32603, "Internal error.");
      }
    },

    close: () => handler.close(),
  };
}
