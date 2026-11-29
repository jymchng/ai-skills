import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/**
 * Two projects, one gate.
 *
 * - `unit` runs in Node against the Hono app via `app.request()`. Fast, and the only project
 *   V8 coverage can instrument.
 * - `workers` runs the real Worker inside the Workers runtime (workerd, through Miniflare):
 *   the bindings, `compatibility_date` and runtime APIs production uses. V8 coverage cannot see
 *   inside workerd, so this project asserts behaviour and contributes no coverage numbers.
 *
 * The 81% floor is therefore measured on `src/**` by the `unit` project, and the `workers`
 * project exists to catch what Node cannot: a Node-only API, a missing binding, a flag.
 */
// wrangler.jsonc lists API_TOKEN under `secrets.required`, and the test pool reads required
// secrets from the environment, so a fixed throwaway value stops it warning that the secret is
// missing on a machine with no `.dev.vars`. If a `.dev.vars` exists, the pool prefers it over
// this value; the Workers tests therefore read the token from `env` instead of hard-coding it.
process.env["API_TOKEN"] = "test-token-0123456789";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      include: ["src/**/*.ts"],
      thresholds: {
        lines: 81,
        functions: 81,
        branches: 81,
        statements: 81,
      },
    },
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/unit/**/*.test.ts"],
        },
      },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
          }),
        ],
        test: {
          name: "workers",
          include: ["tests/workers/**/*.test.ts"],
          // The first request pays for starting workerd and loading the Worker (about 6s on a
          // cold machine); Vitest's 5s default would fail the first test of every run.
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
