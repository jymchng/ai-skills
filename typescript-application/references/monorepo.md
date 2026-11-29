# Monorepos

When several deployables or packages share code, use pnpm workspaces with explicit package boundaries — and add task orchestration only when measured build time justifies it.

The three templates in this skill (`templates/typescript-application`, `typescript-mcp-server`, `typescript-worker`) are deliberately standalone projects, not a workspace. Start there; move to a monorepo when a second deployable needs the first one's code.

## Is a monorepo warranted?

| Situation | Choice |
| --- | --- |
| One deployable, one team | Single package. A workspace adds ceremony for nothing. |
| An API and a worker that share schemas and domain types | Workspace: `apps/api`, `apps/worker`, `packages/schemas`. |
| A web app, an API and a CLI released together | Workspace, one lockfile, atomic cross-package changes. |
| Independent products on different release cadences and owners | Separate repositories; publish shared packages to a registry. |

Do not create `packages/shared` as a dumping ground. Each package owns a coherent responsibility, or it does not exist yet.

## Layout

```text
monorepo/
├── apps/
│   ├── web/            deployable
│   ├── api/            deployable
│   ├── worker/         deployable
│   └── cli/            deployable
├── packages/
│   ├── schemas/        Zod contracts, runtime-agnostic
│   ├── domain/         business rules, no I/O
│   ├── db/             Node-only persistence
│   ├── ui/             browser-only components
│   └── config/         tsconfig / eslint / vitest presets
├── pnpm-workspace.yaml
├── package.json        private, scripts delegate to workspaces
└── AGENTS.md           repository rules (nested AGENTS.md per app/package)
```

```yaml
# pnpm-workspace.yaml
packages:
  - apps/*
  - packages/*
```

Workspace-level pnpm settings (build-script policy, release-age delay) live in this file from pnpm 11, not in a `pnpm` field of `package.json` (see `tooling-dependencies.md`). Reference internal packages with the workspace protocol: `"@acme/schemas": "workspace:*"`. Mark every internal, never-published package `"private": true`.

## Boundaries

Dependency direction is one-way: `apps → packages`, and within packages `domain` and `schemas` sit at the bottom.

| Rule | Why | Enforce with |
| --- | --- | --- |
| Packages never import from `apps/` | Apps are leaves | `dependency-cruiser` rule, workspace lint |
| No circular workspace dependencies | Build order and mental model collapse | `dependency-cruiser` (18.9.0) or `madge` (8.0.0) in CI |
| Declare every dependency in the package that imports it | pnpm's strict `node_modules` fails fast on phantom imports; that is the feature | Leave pnpm strict; never hoist to hide it |
| Import only a package's public entry | Deep imports break on refactor | `exports` map plus `no-restricted-imports` for `@acme/*/src/*` |
| A package has one reason to change | Prevents the shared-junk-drawer | Review at package creation |

### Public surface

Define `exports` deliberately and list `files`; anything not exported is private by construction.

```json
{
  "name": "@acme/schemas",
  "type": "module",
  "exports": {
    ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" }
  },
  "files": ["dist"]
}
```

Internal packages can be built (consumers read `dist/`) or "just-in-time" (the `exports` point at TypeScript source, and the consuming app's bundler or runner transpiles it).

| Style | Strengths | Costs |
| --- | --- | --- |
| Built to `dist/` | Behaves like a published package; any consumer works | Needs a build step and correct ordering; stale `dist/` bites |
| Just-in-time source | No build step, instant edits | Every consumer must transpile workspace TypeScript (bundlers must not externalise it); runtime-only tools such as plain `node` cannot |

Pick one per repository and say so in `AGENTS.md`.

## Runtime isolation

Not all code runs everywhere. Separate by runtime and say so in the package name or docs:

- `schemas` and `domain`: pure TypeScript, no Node, DOM or I/O imports, so servers, workers and browsers can share them.
- `db`, `queue`, file-system code: Node-only. Never import them from `ui` or an edge app.
- `ui` and anything touching `window`/`document`: browser-only. A server package must not depend on it.
- If one package must serve several runtimes, use conditional `exports` (`node`, `browser`, `import`, `default` are standard; other conditions are bundler- or platform-specific, so check your target) rather than runtime `typeof window` branches.

A worker or edge app that accidentally pulls a Node-only package fails at deploy time, not in tests; add a build check for each target runtime (`deploy-cloudflare-workers.md`).

## Shared configuration

| Concern | Approach |
| --- | --- |
| TypeScript | A base config package or `tsconfig.base.json`; each package `extends` it and sets its own `include`. Add project references (`composite`, `tsc -b`) when incremental builds matter. |
| ESLint, Prettier | One shared preset, one root Prettier config; per-package overrides only for real differences. |
| Vitest | A shared base config; each package keeps its own coverage threshold at 81% (`testing.md`). |
| Scripts | Same names everywhere (`build`, `typecheck`, `lint`, `test`), so `pnpm -r run <name>` works. |

## Running tasks

Plain pnpm is enough to begin:

```bash
pnpm -r run typecheck                      # every package
pnpm --filter @acme/api... run build       # a package and its dependencies
pnpm --filter "...[origin/main]" run test  # only packages changed since main (and dependents)
```

`--filter` selectors (including the `...[origin/main]` changed-since form) are documented in `pnpm help` output; verified on pnpm 11.15.0 on 2026-11-29.

Add an orchestrator when CI time is dominated by rebuilding unchanged packages.

```json
{
  "tasks": {
    "build": { "dependsOn": ["^build"], "outputs": ["dist/**"] },
    "typecheck": { "dependsOn": ["^build"] },
    "test": { "dependsOn": ["^build"] },
    "lint": {}
  }
}
```

## Alternatives and trade-offs

| Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| pnpm workspaces only | No extra tool; `-r` and `--filter` cover most needs | No task cache; you order builds yourself | Up to a handful of packages |
| + Turborepo (2.11.13) | Task graph, local and remote caching, small config | Another tool; cache correctness depends on declared `outputs` | CI rebuilds dominate time |
| + Nx (24.1.0) | Affected graph, generators, plugins, module-boundary rules | Heavier mental model and config | Large organisations wanting codified boundaries and scaffolding |
| Separate repos + registry | Independent ownership and cadence | Cross-repo changes are slow | Truly independent products |

Versions verified against the npm registry on 2026-11-29.

## Releases and containers

- Versioning: Changesets (`@changesets/cli` 3.1.0) for per-package semantic versions, or one synchronised version for packages that ship together. Decide once (`build-release-ci.md`).
- Containers: build one image per deployable. `pnpm --filter <app> deploy --prod <dir>` prunes a workspace app to its production dependencies; the command is marked experimental in pnpm 11.15.0's help, so validate it in CI rather than assuming.

## AI instructions

Put repository-wide rules in the root `AGENTS.md`. Give each app and package its own short nested `AGENTS.md` that states only what differs — its runtime constraints, public interface, and its specific test command. See `documentation-ai.md`.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Cannot find module` for something another package installs | Phantom dependency: not declared in this package | Add it to this package's `dependencies` |
| App sees stale code from a workspace package | Consumes old `dist/` | Build dependencies first (`--filter <app>...`) or use just-in-time source |
| Two copies of Zod; `instanceof`/schema mismatches across packages | Version drift | `pnpm why zod`; align versions; make it a `peerDependency` of shared packages |
| Browser bundle contains Node code | A package mixes runtimes | Split the package; use conditional exports |
| Import breaks after moving a file | Deep import into another package's `src/` | Import the public entry; add a lint restriction |
| Cache hit but outputs missing (Turborepo) | `outputs` undeclared | List every artefact path |

## Related references

- `architecture.md` — module boundaries inside a single deployable.
- `typescript-standards.md` — shared strict compiler configuration.
- `tooling-dependencies.md` — pnpm settings and compatibility rules.
- `build-release-ci.md` — CI jobs, containers and releases.
- `testing.md` — per-package coverage floors.
- `documentation-ai.md` — nested `AGENTS.md` conventions.
