import type { Logger } from "../shared/logger";

/** The part of `process` (or any EventEmitter) this module listens on. */
export interface EventSource {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface ShutdownOptions {
  /** Stops the application: drain requests, close the database. */
  readonly stop: () => Promise<void>;
  readonly logger: Logger;
  /** Hard limit for `stop()`. After this the process exits with code 1. */
  readonly timeoutMs: number;
  readonly exit: (code: number) => void;
  /** The emitter signals arrive on. `process` in production, a plain emitter in tests. */
  readonly target?: EventSource;
  readonly signals?: readonly string[];
}

/**
 * Wires process-level events to one graceful shutdown path.
 *
 *  - SIGTERM (what orchestrators send) and SIGINT (Ctrl-C) exit 0 after a clean stop.
 *  - An unhandled rejection or uncaught exception means the process state is unknown, so
 *    it still tries to drain but exits 1.
 *  - A second signal while shutting down is ignored, and `timeoutMs` bounds how long a
 *    stuck connection can delay the exit.
 */
export function registerShutdownHandlers({
  stop,
  logger,
  timeoutMs,
  exit,
  target = process,
  signals = ["SIGTERM", "SIGINT"],
}: ShutdownOptions): void {
  let shuttingDown = false;

  const shutdown = async (reason: string, exitCode: number): Promise<void> => {
    if (shuttingDown) {
      logger.warn({ reason }, "shutdown already in progress");
      return;
    }
    shuttingDown = true;
    logger.info({ reason }, "shutting down");

    const timer = setTimeout(() => {
      logger.error({ timeoutMs }, "graceful shutdown timed out, forcing exit");
      exit(1);
    }, timeoutMs);

    try {
      await stop();
      clearTimeout(timer);
      logger.info({ reason }, "shutdown complete");
      exit(exitCode);
    } catch (error) {
      clearTimeout(timer);
      logger.error({ err: error }, "error during shutdown");
      exit(1);
    }
  };

  for (const signal of signals) {
    target.on(signal, () => void shutdown(signal, 0));
  }
  target.on("unhandledRejection", (reason: unknown) => {
    logger.error({ err: reason }, "unhandled promise rejection");
    void shutdown("unhandledRejection", 1);
  });
  target.on("uncaughtException", (error: unknown) => {
    logger.error({ err: error }, "uncaught exception");
    void shutdown("uncaughtException", 1);
  });
}
