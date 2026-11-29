/**
 * Conventional Commits are enforced locally by the commit-msg hook and again in
 * CI, so the changelog can be generated from history without cleanup passes.
 *
 * `@commitlint/config-conventional` sets `parserPreset` to
 * "conventional-changelog-conventionalcommits", which commitlint resolves from
 * this file's directory. That preset is ESM-only (its `exports` map declares
 * `types` and `import` and nothing else), so a symlinked, non-hoisted copy —
 * exactly what pnpm's isolated layout gives a transitive dependency — fails to
 * resolve with ERR_PACKAGE_PATH_NOT_EXPORTED. Declaring the preset as a direct
 * devDependency links it into `node_modules/`, where commitlint's ESM fallback
 * finds it. Do not move it to `dependencies` or drop it as "transitive": the
 * commit-msg hook is dead without it.
 */
import config from "@commitlint/config-conventional";
import type { UserConfig } from "@commitlint/types";

const userConfig: UserConfig = {
  ...config,
  rules: {
    ...config.rules,
    "type-enum": [
      2,
      "always",
      [
        "feat",
        "fix",
        "docs",
        "style",
        "refactor",
        "perf",
        "test",
        "build",
        "ci",
        "chore",
        "revert",
      ],
    ],
    "subject-case": [2, "never", ["sentence-case", "start-case", "pascal-case", "upper-case"]],
    "body-max-line-length": [2, "always", 100],
    "header-max-length": [2, "always", 100],
  },
};

export default userConfig;
