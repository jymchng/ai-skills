import { pino, type Logger } from "pino";

export type { Logger };

/**
 * Structured logger that writes to **stderr** (file descriptor 2).
 *
 * A stdio MCP server speaks JSON-RPC on stdout; a single diagnostic line there
 * corrupts the stream the client is parsing. Stderr is the channel hosts surface
 * as the server log. The destination is synchronous so the final line before a
 * crash or shutdown is not lost.
 */
export function createLogger(
  level: string,
  destination: NodeJS.WritableStream = process.stderr,
): Logger {
  return pino(
    {
      level,
      base: null,
      timestamp: pino.stdTimeFunctions.isoTime,
      // Never let credentials reach a log line, even by accident.
      redact: {
        paths: [
          "authorization",
          "token",
          "accessToken",
          "headers.authorization",
          "req.headers.authorization",
          "*.authorization",
          "*.token",
        ],
        censor: "[redacted]",
      },
    },
    destination,
  );
}
