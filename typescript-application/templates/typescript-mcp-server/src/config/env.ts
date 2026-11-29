import { z } from "zod";

/** An unset variable and an empty one (`FOO=` in a .env file) mean the same thing. */
const blankAsUndefined = (value: unknown): unknown => (value === "" ? undefined : value);

const optionalUrl = z.preprocess(blankAsUndefined, z.url().optional());

const csv = (fallback: string) =>
  z
    .preprocess((value) => blankAsUndefined(value) ?? fallback, z.string())
    .transform((value) =>
      value
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    );

const LOOPBACK_HOSTS: readonly string[] = ["127.0.0.1", "localhost", "::1", "[::1]"];

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.includes(host);
}

/** Variables every entry point understands. */
const CommonSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"]).default("info"),
});

const HttpSchema = CommonSchema.extend({
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  PUBLIC_URL: optionalUrl,
  ALLOWED_HOSTS: csv("localhost,127.0.0.1,[::1]"),
  ALLOWED_ORIGINS: csv(""),
  MAX_REQUEST_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(64 * 1024 * 1024)
    .default(1_048_576),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(100).max(600_000).default(30_000),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).max(1_000_000).default(120),
  AUTH_MODE: z.enum(["none", "jwt"]).default("none"),
  JWT_ISSUER: optionalUrl,
  JWKS_URI: optionalUrl,
  REQUIRED_SCOPES: csv("mcp"),
}).superRefine((env, ctx) => {
  if (env.AUTH_MODE === "jwt") {
    for (const key of ["JWT_ISSUER", "JWKS_URI", "PUBLIC_URL"] as const) {
      if (env[key] === undefined) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} is required when AUTH_MODE=jwt`,
        });
      }
    }
  } else if (!isLoopbackHost(env.HOST)) {
    ctx.addIssue({
      code: "custom",
      path: ["AUTH_MODE"],
      message: "AUTH_MODE=none is only allowed when HOST is a loopback address; set AUTH_MODE=jwt",
    });
  }
});

export type StdioEnv = z.infer<typeof CommonSchema>;
export type HttpEnv = z.infer<typeof HttpSchema>;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

type EnvSource = Readonly<Record<string, string | undefined>>;

function parseOrThrow<T>(schema: z.ZodType<T>, source: EnvSource): T {
  const parsed = schema.safeParse(source);
  if (parsed.success) return parsed.data;
  // Variable names and reasons only: the values may be secrets.
  const lines = parsed.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
  throw new ConfigError(`Invalid configuration:\n${lines.join("\n")}`);
}

/** Parsed once at startup. A stdio server needs no network settings, so none are required. */
export function loadStdioEnv(source: EnvSource): StdioEnv {
  return parseOrThrow(CommonSchema, source);
}

export function loadHttpEnv(source: EnvSource): HttpEnv {
  return parseOrThrow(HttpSchema, source);
}
