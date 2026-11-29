import type { Readable, Writable } from "node:stream";
import {
  serveStdio,
  StdioServerTransport,
  type StdioServerHandle,
} from "@modelcontextprotocol/server/stdio";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { createServer } from "../create-server";

export interface StdioOptions {
  readonly deps: AppDependencies;
  /** Defaults to the process's stdin. Injectable so tests run without a child process. */
  readonly stdin?: Readable;
  /** Defaults to the process's stdout, which carries protocol messages and nothing else. */
  readonly stdout?: Writable;
}

/**
 * Serves the MCP server over stdio. The entry owns era negotiation: 2025-era and
 * 2026-07-28 clients are both served from the same factory.
 */
export function startStdioServer({ deps, stdin, stdout }: StdioOptions): StdioServerHandle {
  const transport = new StdioServerTransport(stdin ?? process.stdin, stdout ?? process.stdout);
  return serveStdio(() => createServer(deps), {
    transport,
    onerror: (error) => deps.logger.error({ err: error }, "stdio transport error"),
  });
}
