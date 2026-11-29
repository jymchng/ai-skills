import { z } from "zod";

/**
 * The single place that reads configuration. Everything else receives a validated `Env`
 * (or a slice of it) through its constructor, so a missing or malformed variable stops the
 * process at startup instead of surfacing as an `undefined` deep inside a request.
 *
 * There are deliberately no defaults for anything that would be unsafe to guess in
 * production: `DATABASE_URL` is required in every environment.
 */
const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ });

export const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SERVICE_NAME: z.string().min(1).default("typescript-application"),
  HOST: z.string().min(1).default("0.0.0.0"),
  // 0 asks the OS for a free port; tests rely on it, deployments set a fixed one.
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),

  DATABASE_URL: databaseUrl,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_CONNECT_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(120).default(10),
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(100)
    .max(300_000)
    .default(10_000),

  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(100).max(300_000).default(30_000),
  BODY_LIMIT_BYTES: z.coerce.number().int().min(1024).max(52_428_800).default(1_048_576),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(10_000),
  TRUST_PROXY: z.stringbool().default(false),
  OPENAPI_ENABLED: z.stringbool().default(true),
});

export type Env = z.infer<typeof EnvSchema>;

/** The subset the migration runner needs; it must not require unrelated settings. */
export const MigrationEnvSchema = z.object({
  DATABASE_URL: databaseUrl,
  MIGRATIONS_DIR: z.string().min(1).default("migrations"),
});

export type MigrationEnv = z.infer<typeof MigrationEnvSchema>;

export class ConfigError extends Error {
  override readonly name = "ConfigError";

  constructor(readonly problems: readonly string[]) {
    super(
      `Invalid configuration:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`,
    );
  }
}

function parseWith<T>(schema: z.ZodType<T>, source: NodeJS.ProcessEnv): T {
  const result = schema.safeParse(source);
  if (result.success) {
    return result.data;
  }
  // Report names and reasons only. Values can be credentials, so they are never echoed.
  throw new ConfigError(
    result.error.issues.map(
      (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
    ),
  );
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return parseWith(EnvSchema, source);
}

export function loadMigrationEnv(source: NodeJS.ProcessEnv = process.env): MigrationEnv {
  return parseWith(MigrationEnvSchema, source);
}
