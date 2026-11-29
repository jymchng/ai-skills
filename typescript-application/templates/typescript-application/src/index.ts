import { createApplication } from "./bootstrap/application";
import { registerShutdownHandlers } from "./bootstrap/shutdown";
import { ConfigError, loadEnv, type Env } from "./config/env";
import { createLogger } from "./observability/logger";

/**
 * Process entry point. It is intentionally only glue: read configuration, build the
 * application, start it, and hand shutdown to registerShutdownHandlers. Everything with
 * behaviour lives in modules that the test suite imports directly. This file is the one
 * file excluded from coverage because it binds to the real process.
 */
async function main(): Promise<void> {
  let env: Env;
  try {
    env = loadEnv();
  } catch (error) {
    // The logger needs configuration, so a configuration failure is reported on stderr.
    const message = error instanceof ConfigError ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }

  const logger = createLogger(env);
  const application = await createApplication(env, logger);

  registerShutdownHandlers({
    stop: () => application.stop(),
    logger,
    timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    exit: (code) => process.exit(code),
  });

  const address = await application.start();
  logger.info({ address }, "server listening");
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Startup failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});
