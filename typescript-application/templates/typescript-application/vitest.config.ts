import { existsSync } from "node:fs";

import { defineConfig } from "vitest/config";

// Let `pnpm test:integration` find TEST_DATABASE_URL in a local .env without making
// developers export it. Variables already set in the environment (CI) always win.
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

export default defineConfig({
  test: {
    // Two projects, one coverage report. Unit tests need nothing; integration tests need a
    // real PostgreSQL and fail loudly (see tests/integration/global-setup.ts) without one.
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/unit/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "integration",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["tests/integration/global-setup.ts"],
          // One database, one file at a time: parallel files would truncate each other's rows.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      reportsDirectory: "coverage",
      include: ["src/**/*.ts"],
      // src/index.ts only binds the real process (signals, exit, stderr); everything it
      // calls is covered. Nothing else is excluded: do not add real logic here to turn a
      // red run green.
      exclude: ["src/index.ts"],
      thresholds: {
        lines: 81,
        functions: 81,
        branches: 81,
        statements: 81,
      },
    },
  },
});
