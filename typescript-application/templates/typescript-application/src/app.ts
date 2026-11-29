import { randomUUID } from "node:crypto";

import helmet from "@fastify/helmet";
import swagger from "@fastify/swagger";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";

import type { Env } from "./config/env";
import { errorHandler, notFoundHandler } from "./errors/error-handler";
import { healthRoutes, type HealthChecks } from "./modules/health/routes";
import {
  createProjectHandlers,
  projectRoutes,
  type ProjectService,
} from "./modules/projects";

export interface AppConfig {
  readonly requestTimeoutMs: number;
  readonly bodyLimitBytes: number;
  readonly trustProxy: boolean;
  readonly openapiEnabled: boolean;
}

export interface AppDependencies {
  readonly logger: FastifyBaseLogger;
  readonly projectService: ProjectService;
  readonly healthChecks: HealthChecks;
}

export function appConfigFromEnv(env: Env): AppConfig {
  return {
    requestTimeoutMs: env.REQUEST_TIMEOUT_MS,
    bodyLimitBytes: env.BODY_LIMIT_BYTES,
    trustProxy: env.TRUST_PROXY,
    openapiEnabled: env.OPENAPI_ENABLED,
  };
}

/** Accepts an upstream request id only if it is short and made of safe characters. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

export const API_PREFIX = "/api/v1";

/**
 * Builds the HTTP application from explicit dependencies. It never reads the environment
 * and never opens a connection, which is what lets tests assemble it from fakes (unit) or
 * a real database (integration) without touching process state.
 */
export async function buildApp(
  { logger, projectService, healthChecks }: AppDependencies,
  config: AppConfig,
): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: logger,
    genReqId: (request) => {
      const supplied = request.headers["x-request-id"];
      return typeof supplied === "string" && SAFE_REQUEST_ID.test(supplied)
        ? supplied
        : randomUUID();
    },
    requestTimeout: config.requestTimeoutMs,
    bodyLimit: config.bodyLimitBytes,
    trustProxy: config.trustProxy,
    // Finish in-flight requests on shutdown, but do not let idle keep-alive sockets hold
    // the process open.
    forceCloseConnections: "idle",
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  app.addHook("onRequest", (request, reply, done) => {
    void reply.header("x-request-id", request.id);
    done();
  });

  await app.register(helmet);

  if (config.openapiEnabled) {
    await app.register(swagger, {
      openapi: {
        openapi: "3.1.0",
        info: {
          title: "TypeScript application API",
          description: "Example service built from the typescript-application template.",
          version: "0.1.0",
        },
      },
      transform: jsonSchemaTransform,
    });
    app.get("/openapi.json", { schema: { hide: true } }, () => app.swagger());
  }

  await app.register(healthRoutes(healthChecks));
  await app.register(projectRoutes(createProjectHandlers(projectService)), {
    prefix: API_PREFIX,
  });

  return app;
}
