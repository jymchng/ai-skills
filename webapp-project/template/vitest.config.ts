import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { fileURLToPath } from "node:url";

/**
 * Coverage is a gate, not a report: any metric below 81% fails the run, which
 * is why CI reuses this exact config instead of recalculating thresholds.
 * Exclusions are limited to generated code, configuration and the framework
 * files that only Next can execute.
 */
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
    environment: "jsdom",
    globals: true,
    // Real env values, not vi.stubEnv stubs: a suite that calls
    // vi.unstubAllEnvs() cannot wipe the baseline every server module needs.
    env: {
      NODE_ENV: "test",
      SKIP_ENV_VALIDATION: "true",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      BETTER_AUTH_URL: "http://localhost:3000",
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/webapp",
    },
    setupFiles: ["./tests/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}", "tests/**/*.{test,spec}.{ts,tsx}"],
    exclude: ["e2e/**", "node_modules/**", ".next/**"],
    restoreMocks: true,
    clearMocks: true,
    mockReset: true,
    reporters: process.env.CI ? ["default", "github-actions"] : ["default"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov", "json-summary"],
      reportsDirectory: "./coverage",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/**/*.spec.{ts,tsx}",
        "src/**/*.stories.{ts,tsx}",
        "src/**/types.ts",
        "src/db/migrations/**",
        "src/app/**/layout.tsx",
        "src/app/**/loading.tsx",
        "src/app/**/error.tsx",
        "src/app/**/not-found.tsx",
        "src/app/**/page.tsx",
        "src/app/globals.css",
        "src/instrumentation*.ts",
        "src/lib/env.ts",
      ],
      // Strictly greater than 80% overall: the enforced floor is 81%.
      thresholds: {
        lines: 81,
        functions: 81,
        branches: 81,
        statements: 81,
      },
    },
  },
});
