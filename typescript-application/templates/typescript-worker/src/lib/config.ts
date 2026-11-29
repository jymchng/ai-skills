import { z } from "zod";

import { AppError } from "./errors";
import { LOG_LEVELS, type LogLevel } from "./logger";

const LogLevelSchema = z.enum(LOG_LEVELS);

const ConfigSchema = z.object({
  APP_NAME: z.string().min(1),
  LOG_LEVEL: LogLevelSchema.default("info"),
  // A short token is a guessable token. The value is set with `wrangler secret put`.
  API_TOKEN: z.string().min(16),
});

export type Config = z.infer<typeof ConfigSchema>;

const cache = new WeakMap<object, Config>();

/**
 * Validates the bindings once per `env` object and fails closed: a misconfigured deployment
 * answers 500 on the routes that need configuration instead of running with an unset secret.
 * The names of the invalid keys go to the log line (`internal`), not to the caller.
 */
export function getConfig(env: object): Config {
  const cached = cache.get(env);
  if (cached) {
    return cached;
  }
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    throw new AppError("configuration_error", 500, "The service is misconfigured.", {
      internal: { invalidKeys: parsed.error.issues.map((issue) => issue.path.join(".")) },
    });
  }
  cache.set(env, parsed.data);
  return parsed.data;
}

/** Tolerant on purpose: the logger has to work even when the rest of the config is invalid. */
export function logLevelFrom(env: { LOG_LEVEL?: unknown }): LogLevel {
  const parsed = LogLevelSchema.safeParse(env.LOG_LEVEL);
  return parsed.success ? parsed.data : "info";
}
