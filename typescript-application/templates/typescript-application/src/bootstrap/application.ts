import type { FastifyInstance } from "fastify";

import { appConfigFromEnv, buildApp } from "../app";
import type { Env } from "../config/env";
import type { AppLogger } from "../observability/logger";
import { compose } from "./dependencies";

export interface Application {
  readonly app: FastifyInstance;
  /** Starts listening and resolves with the bound address, e.g. `http://127.0.0.1:3000`. */
  start(): Promise<string>;
  /**
   * Stops accepting connections, lets in-flight requests finish, then closes the database
   * pool. Idempotent.
   */
  stop(): Promise<void>;
}

export async function createApplication(
  env: Env,
  logger: AppLogger,
): Promise<Application> {
  const composition = compose(env, logger);
  const app = await buildApp(composition.dependencies, appConfigFromEnv(env));

  // Close the pool only after Fastify has drained requests, never before.
  app.addHook("onClose", async () => {
    await composition.close();
  });

  let stopping: Promise<void> | undefined;

  return {
    app,
    async start() {
      return app.listen({ host: env.HOST, port: env.PORT });
    },
    stop() {
      stopping ??= app.close();
      return stopping;
    },
  };
}
