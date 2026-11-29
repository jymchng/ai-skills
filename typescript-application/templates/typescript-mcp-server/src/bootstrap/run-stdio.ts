import type { Readable, Writable } from "node:stream";
import type { StdioServerHandle } from "@modelcontextprotocol/server/stdio";
import { ConfigError, loadStdioEnv } from "../config/env";
import { createLogger } from "../observability/logger";
import { startStdioServer } from "../server/transports/stdio";
import { createDependencies } from "./dependencies";

/** The slice of `process` the entry point touches, so tests can substitute it. */
export interface ProcessLike {
  readonly stdin: Readable;
  readonly stdout: Writable;
  readonly stderr: Writable;
  once(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  exit(code: number): unknown;
}

/**
 * Entry point for the stdio transport.
 *
 * stdout belongs to the protocol. Everything this function reports — including a
 * configuration failure — goes to stderr.
 */
export function runStdio(
  env: Readonly<Record<string, string | undefined>>,
  proc: ProcessLike = process,
): StdioServerHandle | undefined {
  let level: string;
  try {
    level = loadStdioEnv(env).LOG_LEVEL;
  } catch (error) {
    const message = error instanceof ConfigError ? error.message : "Invalid configuration.";
    proc.stderr.write(`${message}\n`);
    proc.exit(1);
    return undefined;
  }

  const logger = createLogger(level, proc.stderr);
  const handle = startStdioServer({
    deps: createDependencies(logger),
    stdin: proc.stdin,
    stdout: proc.stdout,
  });
  logger.info({ transport: "stdio" }, "mcp stdio server started");

  const shutdown = (signal: string): void => {
    logger.info({ signal }, "shutting down");
    void handle.close().finally(() => {
      proc.exit(0);
    });
  };
  proc.once("SIGINT", () => {
    shutdown("SIGINT");
  });
  proc.once("SIGTERM", () => {
    shutdown("SIGTERM");
  });
  return handle;
}
