import type { FastifyInstance } from "fastify";

import { buildApp, type AppConfig } from "../../src/app";
import type { HealthChecks } from "../../src/modules/health/routes";
import { createProjectService, type ProjectService } from "../../src/modules/projects";
import { createLogger } from "../../src/observability/logger";
import {
  createInMemoryProjectRepository,
  type InMemoryProjectRepository,
} from "./in-memory-project-repository";

export const testConfig: AppConfig = {
  requestTimeoutMs: 5_000,
  bodyLimitBytes: 1_024 * 16,
  trustProxy: false,
  openapiEnabled: true,
};

export interface TestApp {
  readonly app: FastifyInstance;
  readonly repository: InMemoryProjectRepository;
}

export interface TestAppOptions {
  readonly projectService?: ProjectService;
  readonly healthChecks?: HealthChecks;
  readonly config?: Partial<AppConfig>;
}

/**
 * The full HTTP application over an in-memory repository and a silent logger: every route,
 * validator, serializer and error handler is real, only persistence is faked. Requests go
 * through `app.inject`, so no port is opened.
 */
export async function buildTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const logger = createLogger({ LOG_LEVEL: "silent", SERVICE_NAME: "test" });
  const repository = createInMemoryProjectRepository();
  const app = await buildApp(
    {
      logger,
      projectService:
        options.projectService ?? createProjectService({ repository, logger }),
      healthChecks: options.healthChecks ?? { database: () => Promise.resolve() },
    },
    { ...testConfig, ...options.config },
  );
  return { app, repository };
}
