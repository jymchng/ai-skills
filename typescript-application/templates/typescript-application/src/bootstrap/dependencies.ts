import type { AppDependencies } from "../app";
import type { Env } from "../config/env";
import { createDatabase, type DatabaseHandle } from "../infrastructure/database/client";
import {
  createDrizzleProjectRepository,
  createProjectService,
} from "../modules/projects";
import type { AppLogger } from "../observability/logger";

export interface Composition {
  readonly dependencies: AppDependencies;
  /** Releases everything the composition opened. Safe to call once, after the server stops. */
  close(): Promise<void>;
}

/**
 * The composition root: the only place that knows which concrete implementation backs each
 * interface. Everything is passed down explicitly: there is no container and no global,
 * so reading a constructor tells you what a unit depends on.
 */
export function compose(env: Env, logger: AppLogger): Composition {
  const database: DatabaseHandle = createDatabase({
    url: env.DATABASE_URL,
    poolMax: env.DATABASE_POOL_MAX,
    connectTimeoutSeconds: env.DATABASE_CONNECT_TIMEOUT_SECONDS,
    statementTimeoutMs: env.DATABASE_STATEMENT_TIMEOUT_MS,
  });

  const projectService = createProjectService({
    repository: createDrizzleProjectRepository(database.db),
    logger,
  });

  return {
    dependencies: {
      logger,
      projectService,
      healthChecks: { database: () => database.ping() },
    },
    close: () => database.close(),
  };
}
