import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Builds dist/ once so the stdio test spawns the code that would ship.
    globalSetup: ["tests/global-setup.ts"],
    // Several tests spawn built executables; a loaded machine can take many seconds.
    testTimeout: 45_000,
    hookTimeout: 30_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      include: ["src/**/*.ts"],
      exclude: [
        // Two-line executables that call into tested modules: `main(process.env)`.
        // Their behaviour is exercised end to end by tests/integration/stdio-process.test.ts,
        // which spawns the built file in a child process that v8 coverage cannot see.
        "src/index.ts",
        "src/http.ts",
      ],
      reportOnFailure: true,
      thresholds: {
        lines: 81,
        functions: 81,
        branches: 81,
        statements: 81,
      },
    },
  },
});
