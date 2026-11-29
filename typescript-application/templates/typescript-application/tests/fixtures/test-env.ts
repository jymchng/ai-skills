import { loadEnv, type Env } from "../../src/config/env";

/** The URL unit tests put in `Env`. Unit tests never connect to it. */
export const UNIT_DATABASE_URL = "postgres://app:app@127.0.0.1:5432/app_test";

/** A valid, silent test configuration. Pass overrides as raw environment strings. */
export function testEnv(overrides: NodeJS.ProcessEnv = {}): Env {
  return loadEnv({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DATABASE_URL: UNIT_DATABASE_URL,
    ...overrides,
  });
}
