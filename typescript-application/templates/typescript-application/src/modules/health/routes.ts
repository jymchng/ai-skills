import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { DependencyUnavailableError } from "../../errors/app-error";
import { errorResponseSchema } from "../../errors/schemas";

export interface HealthChecks {
  /** Resolves when the database answers; rejects when it does not. */
  readonly database: () => Promise<void>;
}

const livenessSchema = z.object({ status: z.literal("ok"), uptimeSeconds: z.number() });
const readinessSchema = z.object({
  status: z.literal("ready"),
  checks: z.object({ database: z.literal("up") }),
});

/**
 * `/health` answers "is the process alive?" and never touches a dependency, so an
 * orchestrator does not restart a healthy process just because the database is down.
 * `/ready` answers "should traffic be sent here?" and does check the database; a failing
 * readiness probe takes the instance out of rotation without killing it.
 */
export function healthRoutes(checks: HealthChecks): FastifyPluginAsyncZod {
  // Fastify plugins are async by contract even when registration needs no await.
  // eslint-disable-next-line @typescript-eslint/require-await
  return async (app) => {
    app.get(
      "/health",
      {
        schema: {
          hide: true,
          response: { 200: livenessSchema },
        },
      },
      () => ({ status: "ok" as const, uptimeSeconds: Math.round(process.uptime()) }),
    );

    app.get(
      "/ready",
      {
        schema: {
          hide: true,
          response: { 200: readinessSchema, 503: errorResponseSchema },
        },
      },
      async (request) => {
        try {
          await checks.database();
        } catch (error) {
          throw new DependencyUnavailableError("The database is not reachable.", {
            cause: error,
          });
        }
        request.log.debug("readiness check passed");
        return { status: "ready" as const, checks: { database: "up" as const } };
      },
    );
  };
}
