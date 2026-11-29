import type { Writable } from "node:stream";
import { createRemoteJWKSet } from "jose";
import { ConfigError, loadHttpEnv, type HttpEnv } from "../config/env";
import { createLogger, type Logger } from "../observability/logger";
import { createJwtVerifier } from "../server/auth/jwt-verifier";
import { createFixedWindowLimiter } from "../server/middleware/rate-limit";
import { createHttpApp, type HttpAuthOptions } from "../server/transports/http";
import { listen, type RunningServer } from "../server/transports/node-server";
import { createDependencies } from "./dependencies";

export interface HttpProcessLike {
  readonly stderr: Writable;
  once(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  exit(code: number): unknown;
}

function authFromEnv(env: HttpEnv): HttpAuthOptions {
  if (env.AUTH_MODE === "none") return { mode: "none" };
  // The schema guarantees these are present when AUTH_MODE=jwt; this narrows the types.
  if (env.JWT_ISSUER === undefined || env.JWKS_URI === undefined || env.PUBLIC_URL === undefined) {
    throw new ConfigError("AUTH_MODE=jwt needs JWT_ISSUER, JWKS_URI and PUBLIC_URL.");
  }
  const resourceUrl = new URL(env.PUBLIC_URL);
  return {
    mode: "jwt",
    resourceUrl,
    issuer: env.JWT_ISSUER,
    requiredScopes: env.REQUIRED_SCOPES,
    verifier: createJwtVerifier({
      key: createRemoteJWKSet(new URL(env.JWKS_URI)),
      issuer: env.JWT_ISSUER,
      audience: resourceUrl.href,
    }),
  };
}

/** Builds and starts the HTTP server from validated configuration. */
export async function startHttp(env: HttpEnv, logger: Logger): Promise<RunningServer> {
  const app = createHttpApp({
    deps: createDependencies(logger),
    auth: authFromEnv(env),
    allowedHosts: env.ALLOWED_HOSTS,
    allowedOrigins: env.ALLOWED_ORIGINS.length > 0 ? env.ALLOWED_ORIGINS : env.ALLOWED_HOSTS,
    maxRequestBytes: env.MAX_REQUEST_BYTES,
    requestTimeoutMs: env.REQUEST_TIMEOUT_MS,
    ...(env.RATE_LIMIT_PER_MINUTE > 0
      ? {
          rateLimiter: createFixedWindowLimiter({
            limit: env.RATE_LIMIT_PER_MINUTE,
            windowMs: 60_000,
          }),
        }
      : {}),
  });
  return listen(app, {
    host: env.HOST,
    port: env.PORT,
    maxRequestBytes: env.MAX_REQUEST_BYTES,
    logger,
  });
}

/** Entry point for the Streamable HTTP transport: validate, start, and shut down on signal. */
export async function runHttp(
  source: Readonly<Record<string, string | undefined>>,
  proc: HttpProcessLike = process,
): Promise<RunningServer | undefined> {
  let env: HttpEnv;
  try {
    env = loadHttpEnv(source);
  } catch (error) {
    proc.stderr.write(
      `${error instanceof ConfigError ? error.message : "Invalid configuration."}\n`,
    );
    proc.exit(1);
    return undefined;
  }

  const logger = createLogger(env.LOG_LEVEL, proc.stderr);
  const running = await startHttp(env, logger);

  const shutdown = (signal: string): void => {
    logger.info({ signal }, "shutting down");
    void running
      .close()
      .catch((error: unknown) => {
        logger.error({ err: error }, "error during shutdown");
      })
      .finally(() => {
        proc.exit(0);
      });
  };
  proc.once("SIGINT", () => {
    shutdown("SIGINT");
  });
  proc.once("SIGTERM", () => {
    shutdown("SIGTERM");
  });
  return running;
}
