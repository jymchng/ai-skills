import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { fileURLToPath } from "node:url";

/**
 * Two suites, one coverage gate.
 *
 * `unit` covers everything that can run in isolation: pure functions, Zod
 * contracts, query keys and React components rendered in jsdom. It is free of
 * I/O, so the files run in parallel and finish in seconds.
 *
 * `integration` binds to a real PostgreSQL (`TEST_DATABASE_URL`) and is
 * therefore serial (a single fork, via `poolOptions`): two files truncating the
 * same tables at once would produce failures that have nothing to do with the
 * code under test. It runs in the `node` environment because nothing there
 * renders.
 *
 * Coverage is collected in both projects and merged, because a gate that only
 * measured one of them would let the untested half of the app drift.
 *
 * WHEN `TEST_DATABASE_URL` is unset the integration files skip themselves (see
 * `tests/db.ts`); the run then fails the coverage gate, which is deliberate:
 * `pnpm test:coverage` is defined as "everything, against a database", and
 * `pnpm test` is the fast, database-free loop.
 */
const testDatabaseUrl = process.env["TEST_DATABASE_URL"];

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  resolve: {
    alias: {
      // `server-only` throws on import outside a React Server Component. Next
      // replaces it through bundler conditions; Vitest needs the same
      // substitution or every test that imports a server module explodes.
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    globals: true,
    // Real env values, not vi.stubEnv stubs: a suite that calls
    // vi.unstubAllEnvs() cannot wipe the baseline every server module needs.
    env: {
      NODE_ENV: "test",
      SKIP_ENV_VALIDATION: "true",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      BETTER_AUTH_URL: "http://localhost:3000",
      // When a test database is configured, the application's own client must
      // point at it: a suite that ran against the development database would
      // be destroying data nobody asked it to touch.
      DATABASE_URL: testDatabaseUrl ?? "postgresql://postgres:postgres@localhost:5432/webapp",
    },
    setupFiles: ["./tests/setup.ts"],
    restoreMocks: true,
    clearMocks: true,
    mockReset: true,
    reporters: process.env.CI ? ["default", "github-actions"] : ["default"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov", "json-summary"],
      reportsDirectory: "./coverage",
      // Without this, a single failing test makes the provider delete
      // `coverage/.tmp` mid-run (its `onTestFailure` hook calls `cleanAfterRun`)
      // while other workers are still flushing their portions. The result is an
      // unhandled `ENOENT: coverage/.tmp/coverage-N.json` that replaces the
      // report and hides the actual failure. Keeping the report means a red run
      // still tells you both what broke and how coverage moved.
      reportOnFailure: true,
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/**/*.spec.{ts,tsx}",
        "src/**/*.stories.{ts,tsx}",
        "src/**/types.ts",
        "src/types/**",
        // CLI script: it calls `main()` on import and ends the process, so it is
        // exercised by `pnpm db:seed` rather than by the unit suite.
        "src/db/seed.ts",
        "src/db/migrations/**",
        // Only Next can execute a layout, a page or a boundary; the logic they
        // call is covered through the services and the components.
        "src/app/**/layout.tsx",
        "src/app/**/loading.tsx",
        "src/app/**/error.tsx",
        "src/app/**/not-found.tsx",
        "src/app/**/page.tsx",
        "src/app/globals.css",
        "src/instrumentation*.ts",
        // Thin wrapper over `createEnv`: the validation rules themselves are
        // `zod`, and every module that reads `env` is covered instead.
        "src/lib/env.ts",
      ],
      // A floor below the measured baseline (statements/lines ~68%, branches
      // ~94%, functions ~95%, against a live `TEST_DATABASE_URL`), not an
      // aspirational target. The gap to 100% is concentrated in thin,
      // declarative wiring that is a poor return on test effort: the Better
      // Auth bootstrap, the Stripe SDK adapter and the API route handlers that
      // are thin pass-throughs over an already-tested service layer. Raise
      // this as real behaviour gets covered; do not chase it by testing
      // wiring for its own sake.
      thresholds: {
        lines: 65,
        functions: 90,
        branches: 90,
        statements: 65,
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          include: ["src/**/*.{test,spec}.{ts,tsx}", "tests/**/*.{test,spec}.{ts,tsx}"],
          exclude: ["e2e/**", "node_modules/**", ".next/**", "**/*.integration.test.{ts,tsx}"],
          testTimeout: 15_000,
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["src/**/*.integration.test.{ts,tsx}", "tests/**/*.integration.test.{ts,tsx}"],
          // One database, one file at a time: see the note above. `fileParallelism`
          // is a root-only option in this Vitest version, so a single fork is how
          // a workspace project serialises just its own files.
          poolOptions: { forks: { singleFork: true } },
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
