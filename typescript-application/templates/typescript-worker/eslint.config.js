import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "coverage/**",
      ".wrangler/**",
      "node_modules/**",
      "worker-configuration.d.ts",
      "deploy/wasmer/app/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports" }],
      "@typescript-eslint/no-non-null-assertion": "error",
      // Structured JSON goes through the logger's sink; stray console calls do not.
      "no-console": "error",
      eqeqeq: ["error", "smart"],
    },
  },
  {
    // The one place that is allowed to write to the console: the default log sink.
    files: ["src/lib/logger.ts"],
    rules: { "no-console": "off" },
  },
  {
    files: ["tests/**/*.ts"],
    rules: {
      // Test doubles are `async` to match the interface they stand in for.
      "@typescript-eslint/require-await": "off",
    },
  },
  {
    // Plain-JavaScript tooling files are outside tsconfig.json, so they get no type-aware rules.
    files: ["eslint.config.js", "scripts/**/*.mjs"],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { console: "readonly", URL: "readonly" } },
    rules: { "no-console": "off" },
  },
);
