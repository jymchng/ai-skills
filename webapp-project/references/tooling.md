# Tooling

The toolchain a `webapp-project` ships with, what each command does, and which guard rail catches which class of mistake.

Everything is driven by **pnpm** scripts defined in `package.json`. CI runs the same scripts developers run locally, so a red pipeline is reproducible on a laptop.

## Runtime baseline

| Requirement | Version | Enforced by |
| --- | --- | --- |
| Node.js | `>=22.12.0` | `engines.node`, `.npmrc` `engine-strict=true` |
| pnpm | `>=11.0.0` (`packageManager: pnpm@11.15.0`) | `engines.pnpm`, Corepack |
| TypeScript | 5.9.3 | `pnpm typecheck` |
| Next.js | 15.5.29 (App Router, `output: "standalone"`) | `next dev` / `next build` |
| React | 19.3.1 | peer resolution |

`engine-strict=true` means a wrong Node version fails at install time rather than at runtime.

## Script reference

| Script | Command | When to run |
| --- | --- | --- |
| `pnpm dev` | `next dev` | Local development, hot reload. |
| `pnpm build` | `next build` | Before pushing anything that touches routing, env, or `next.config.ts`. |
| `pnpm start` | `next start` | Serve a production build locally. |
| `pnpm preview` | `next build && next start` | Answer "does this work when built?". |
| `pnpm lint` | `eslint .` | Every change; also runs through lint-staged. |
| `pnpm lint:fix` | `eslint . --fix` | Autofixable violations only. |
| `pnpm format` | `prettier --write .` | Before committing formatting churn. |
| `pnpm format:check` | `prettier --check .` | Part of `check`; fails on any unformatted file. |
| `pnpm typecheck` | `tsc --noEmit` | Part of `check` and the pre-push hook. |
| `pnpm test` | `vitest run` | Unit/component tests, single pass. |
| `pnpm test:watch` | `vitest` | Interactive while developing. |
| `pnpm test:coverage` | `vitest run --coverage` | Coverage gate (81% per metric). |
| `pnpm test:e2e` | `playwright test` | Journeys against a real server and database. |
| `pnpm test:e2e:ui` | `playwright test --ui` | Debugging e2e flows. |
| `pnpm check` | `format:check && lint && typecheck && test:coverage` | The pre-PR gate; mirrors CI. |
| `pnpm check:fix` | `format && lint:fix && typecheck` | Clear mechanical failures first, then re-run `check`. |
| `pnpm analyze` | `ANALYZE=true next build` | Bundle investigation. |
| `pnpm knip` | `knip` | Dead files, unused exports, unused dependencies. |
| `pnpm deps:check` | `pnpm outdated --recursive` | Monthly dependency review. |
| `pnpm deps:update` | `pnpm update --recursive --latest --interactive` | Deliberate upgrades, then `pnpm check`. |
| `pnpm clean` | `rm -rf .next coverage .turbo node_modules/.cache` | When caches lie. |
| `pnpm storybook` | Storybook dev server | Component work in isolation. |
| `pnpm build-storybook` | Static Storybook | Visual review / publishing. |
| `pnpm db:*` | `drizzle-kit` / `tsx src/db/seed.ts` | See `database.md`. |
| `pnpm prepare` | Installs Husky hooks | Runs automatically on `pnpm install`. |

`pnpm check` is the contract. Anything that passes `check` may be pushed; anything that fails it must not be.

## ESLint

Flat config in `eslint.config.mjs`, TypeScript-aware, with Prettier last so the two never argue about formatting.

| Layer | Source | Purpose |
| --- | --- | --- |
| JS baseline | `@eslint/js` recommended | Obvious bugs (`no-undef`-class issues). |
| TypeScript | `typescript-eslint` recommended + type-checked rules via `projectService` | `no-floating-promises`, `await-thenable`, `require-await`, `no-misused-promises`. |
| Framework | `next/core-web-vitals`, `next/typescript` | App Router correctness and Core Web Vitals regressions. |
| Accessibility | `eslint-plugin-jsx-a11y` recommended | Missing labels, roles, keyboard traps. |
| Formatting | `eslint-config-prettier` (last) | Disables stylistic rules Prettier owns. |

Notable rule choices:

- `@typescript-eslint/no-explicit-any: error` — `unknown` plus a `zod` parse or a type guard instead.
- `@typescript-eslint/consistent-type-imports: error` — type-only imports keep client bundles lean.
- `no-unused-vars` with `^_` ignore patterns — intentional unused parameters stay readable.
- `no-console` warns, allowing `warn` and `error`; `info`/`log` are not acceptable in production paths.
- Tests (`tests/**`, `**/*.test.tsx`) and `e2e/**` relax `no-non-null-assertion` and `no-console`.

## Prettier

`prettier.config.mjs` with `prettier-plugin-tailwindcss`, so class strings are sorted deterministically. Generated and vendored paths are excluded in `.prettierignore` — notably `src/db/migrations/`, `.next/`, `coverage/`, and `pnpm-lock.yaml`. Never hand-format SQL that Drizzle generated.

## Git hooks (Husky + lint-staged + commitlint)

| Hook | Runs | Cost | Bypass |
| --- | --- | --- | --- |
| `pre-commit` | `lint-staged` on staged files only | Milliseconds | `git commit --no-verify` |
| `commit-msg` | `commitlint --edit` (Conventional Commits) | Instant | Not recommended |
| `pre-push` | `pnpm typecheck && pnpm test` | Seconds to a minute | `git push --no-verify` |

Staged-file linting cannot see a broken type in an untouched file, which is exactly what `pre-push` catches. `--no-verify` is for emergencies, not for avoiding a fix.

Commit message shape:

```
type(scope): imperative subject

optional body explaining why
```

Allowed types come from `@commitlint/config-conventional` (`feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `build`, `ci`, `perf`, `revert`). Release tooling and changelog generation read these prefixes.

`conventional-changelog-conventionalcommits` is a **direct** devDependency on purpose. `@commitlint/config-conventional` names it as `parserPreset`, and commitlint resolves that name from the directory of `commitlint.config.ts`. The preset is ESM-only (`exports` declares `types` + `import`, no `require`/`default`), so a transitively installed copy that pnpm's isolated linker leaves inside `.pnpm/` is unreachable: the CLI dies with `ERR_PACKAGE_PATH_NOT_EXPORTED` before it reads a single rule. Keeping it in `devDependencies` puts a link in the project's own `node_modules/`, which commitlint's ESM fallback resolves. `test -f node_modules/conventional-changelog-conventionalcommits/package.json && echo "feat: smoke" | pnpm exec commitlint` is the one-line regression check.

## Knip and dependency hygiene

`knip.json` declares the real entry points — App Router files, `next.config.ts`, `drizzle.config.ts`, `src/db/seed.ts`, migrations, `.storybook/main.ts` and stories — so framework-driven imports are not reported as unused. Rules: files/dependencies/unlisted are errors; unused exports and types are warnings.

`renovate.json` groups upgrades: framework (Next/React), database (Drizzle), lint/format, test tooling, and everything else, with `rangeStrategy: "bump"`, dashboard approval for major framework bumps, and lockfile maintenance monthly.

## Bundle analysis

`pnpm analyze` sets `ANALYZE=true`, which makes `next.config.ts` dynamically import `@next/bundle-analyzer`. The analyzer is loaded only in that mode, so production builds never include it. Investigate when a client component crosses ~150 kB gzipped, usually an unintended whole-library import.

## Storybook

Storybook 10 with `@storybook/nextjs`: stories live beside the component (`Component.stories.tsx`) and are excluded from coverage. Use it for visual states that are expensive to reach in the app (empty, error, loading, long text).

## Editor and environment

| Setting | Value | Reason |
| --- | --- | --- |
| Formatter | Prettier (format on save) | Matches `format:check`. |
| ESLint | Flat config, autofix on save | Same rules as CI. |
| TypeScript | Workspace version, not the editor's | Prevents phantom errors. |
| Tailwind IntelliSense | `tailwind.config.ts` | Class completion and sorting agree with Prettier. |
| Env files | Copy `.env.example` → `.env` | `.env` is git-ignored; see `security.md`. |

## Alternatives and trade-offs

| Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| ESLint + Prettier (this template) | ESLint owns correctness, Prettier owns formatting, both are the ecosystem default; every editor and CI system already understands them; type-aware rules catch real bugs | Two tools, two configs, and the "which tool owns this rule" question recurs | You want maximum rule coverage and zero surprises. |
| Biome | One binary, one config, ~20x faster; formatter and linter built in; excellent Next.js support | Smaller rule set than typescript-eslint (as of v2), no type-aware rules, plugin ecosystem far smaller | Lint/format time is a real bottleneck, or you want one tool and fewer dependencies. |
| `oxlint` | Extremely fast, native, ESLint-compatible rule names | Rules only — no formatter, incomplete coverage | You want a pre-commit fast path in front of ESLint. |
| `tsc --noEmit` alone | Zero extra tooling | Catches types only: unused imports, hook dependencies, accessibility and floating promises all pass | Never as the only check. |
| Prettier only | No rule debate at all | No correctness rules | A very small codebase with disciplined review. |

Biome is the credible alternative and the migration is mostly mechanical (`biome check --write`), but the type-aware rules in this template (`no-floating-promises`, `require-await`, `consistent-type-imports`) are exactly the ones that catch real Next.js bugs — an unawaited `redirect()`-adjacent promise, an async handler that never awaits — and Biome does not have an equivalent yet. Revisit when it does; the cost of switching is one config file and a pre-commit hook.

## Package manager and runtime

| Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| pnpm (this template) | Content-addressed store, strict `node_modules` (no phantom dependencies), fast, `pnpm dlx`, first-class workspaces | Some tools assume hoisted `node_modules`; occasional `onlyBuiltDependencies` prompts | Default for apps; the strictness is a feature. |
| npm | Ships with Node, zero setup, universally understood | Slow on large trees, no phantom-dependency protection, weaker workspace ergonomics | A contributor's first five minutes matter more than CI minutes. |
| Yarn (Berry) | Plug'n'Play removes `node_modules`, strong constraints | PnP breaks tools that read the filesystem; a smaller plugin ecosystem now | You want strict dependency enforcement and no hoisting at all. |
| Bun | Very fast install and runtime, built-in test runner and bundler, Node-compatible APIs | Not 1:1 with Node for every native module; production platforms are still Node-first; `drizzle-kit` and `next build` edge cases appear | Local scripts and tests, with production still on Node. |
| Node 24 LTS | Matches production runtimes, stable | Slower installs than Bun (mitigated by pnpm) | Always the production runtime. |

Bun as the *package manager* (`bun install`, `bunx`) is largely a drop-in for this template, with one caveat that bites: the lockfile is `pnpm-lock.yaml`, so mixing the two produces divergent trees. Pick one per repository and enforce it with `packageManager` in `package.json`. Bun as the *runtime* for `next build` is not supported in the same way Node is — deploy on Node even if you develop on Bun.

Whatever you choose, keep the contract in `package.json` `scripts` unchanged; CI, hooks and documentation all reference `pnpm <script>`. Renaming the runner means editing `.github/workflows/*`, `.husky/*` and the docs in one change, which is the point of having the scripts indirection at all.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `ERR_PNPM_UNSUPPORTED_ENGINE` | Node below 22.12 | Switch Node. |
| Types resolve in editor but `tsc` fails | Editor TS version drift | Use the workspace TypeScript. |
| Lint passes locally, CI fails | Uncommitted formatting | `pnpm format && pnpm check`. |
| Tests pass alone, fail in suite | Shared mock state | `clearMocks`/`mockReset` are on; reset any module-level fixture. |
| Build succeeds, runtime 500 | Missing env var | `src/lib/env.ts` throws at boot — read the message. |
| `knip` reports framework files | Entry pattern lost | Restore the pattern in `knip.json`. |
| Stale Next types | Cache | `pnpm clean && pnpm dev`. |
