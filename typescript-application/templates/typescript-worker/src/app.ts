import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { getConfig, logLevelFrom } from "./lib/config";
import { AppError, toErrorBody, type ErrorCode } from "./lib/errors";
import { consoleSink, createLogger, type LogSink } from "./lib/logger";
import type { AppEnv } from "./lib/types";
import { createNotesRoutes } from "./modules/notes/routes";
import type { NoteStore } from "./modules/notes/store";

export interface AppDeps {
  store: NoteStore;
  /** Where log lines go. Defaults to `console`, which Workers Logs ingests. */
  logSink?: LogSink | undefined;
}

const REQUEST_ID = /^[\w.-]{8,64}$/;

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return "validation_error";
    case 401:
      return "unauthorized";
    case 404:
      return "not_found";
    case 413:
      return "payload_too_large";
    default:
      return "internal_error";
  }
}

/**
 * Composition root for the HTTP surface. Dependencies are passed in (`deps`) rather than
 * imported, so tests build an app around a fake store and a captured log sink.
 */
export function createApp(deps: AppDeps): Hono<AppEnv> {
  const sink = deps.logSink ?? consoleSink;
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    const incoming = c.req.header("x-request-id");
    const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
    const logger = createLogger(logLevelFrom(c.env), sink, { requestId });
    c.set("requestId", requestId);
    c.set("logger", logger);
    c.header("x-request-id", requestId);

    const startedAt = Date.now();
    try {
      await next();
    } catch (error) {
      // Hono only routes `Error` instances to `onError`; anything else (a string, a rejected
      // non-Error) would escape as an unhandled exception and surface as a platform error page.
      throw error instanceof Error
        ? error
        : new Error(`Non-Error value thrown: ${String(error)}`, { cause: error });
    }
    logger.info("request", {
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      status: c.res.status,
      durationMs: Date.now() - startedAt,
    });
  });
  app.use("*", secureHeaders());

  app.get("/", (c) => c.json({ name: c.env.APP_NAME, version: "0.1.0" }));

  // Liveness: answers without touching configuration, so a bad deploy still reports "alive"
  // and /ready is what says "not usable".
  app.get("/health", (c) => c.json({ status: "ok" }));

  app.get("/ready", (c) => {
    try {
      const config = getConfig(c.env);
      return c.json({ status: "ready", app: config.APP_NAME });
    } catch (error) {
      if (error instanceof AppError && error.code === "configuration_error") {
        throw new AppError("configuration_error", 503, "The service is not ready.", {
          internal: error.internal,
        });
      }
      throw error;
    }
  });

  app.route("/v1/notes", createNotesRoutes(deps.store));

  app.notFound(() => {
    throw new AppError("not_found", 404, "Route not found.");
  });

  app.onError((error, c) => {
    const requestId = c.get("requestId") as string | undefined;
    const logger = c.get("logger") as AppEnv["Variables"]["logger"] | undefined;
    const id = requestId ?? "unknown";
    const log = logger ?? createLogger("info", sink);

    if (error instanceof AppError) {
      const fields = { code: error.code, status: error.status, internal: error.internal };
      if (error.status >= 500) {
        log.error("request failed", fields);
      } else {
        log.warn("request rejected", fields);
      }
      return c.json(toErrorBody(error, id), error.status);
    }

    if (error instanceof HTTPException) {
      // Thrown by Hono itself, for example on malformed JSON.
      const status: ContentfulStatusCode = error.status;
      log.warn("request rejected", { status, reason: error.message });
      return c.json(
        toErrorBody(new AppError(codeForStatus(status), status, error.message), id),
        status,
      );
    }

    log.error("unhandled error", {
      name: error instanceof Error ? error.name : "NonError",
      reason: error instanceof Error ? error.message : String(error),
    });
    return c.json(
      toErrorBody(new AppError("internal_error", 500, "Something went wrong."), id),
      500,
    );
  });

  return app;
}
