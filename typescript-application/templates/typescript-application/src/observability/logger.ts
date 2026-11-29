import { pino, type DestinationStream, type Logger as PinoLogger } from "pino";

import type { Env } from "../config/env";

/**
 * Fields that must never reach a log line. Pino replaces them with `[Redacted]` before
 * serialising, so even a handler that logs a whole request or an upstream payload cannot
 * leak a credential. Extend this list when a new secret-bearing field is introduced.
 */
export const REDACTED_PATHS: readonly string[] = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  "*.password",
  "*.passwordHash",
  "*.token",
  "*.accessToken",
  "*.refreshToken",
  "*.secret",
  "*.apiKey",
  "*.connectionString",
  "*.databaseUrl",
];

export type AppLogger = PinoLogger;

export function createLogger(
  env: Pick<Env, "LOG_LEVEL" | "SERVICE_NAME">,
  destination?: DestinationStream,
): AppLogger {
  return pino(
    {
      level: env.LOG_LEVEL,
      base: { service: env.SERVICE_NAME },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: [...REDACTED_PATHS], censor: "[Redacted]" },
    },
    destination,
  );
}
