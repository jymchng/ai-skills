# Tooling and Dependencies

Runtime, package manager, quality toolchain, logging and supply-chain controls — and the rule that "latest" is not the same as "compatible".

Versions in this file were verified against the npm registry, the Node.js release schedule and pnpm's own help output on **2026-11-29**. They age quickly: re-check with `npm view <pkg> version engines peerDependencies` before pinning, and treat a stale table as a prompt to re-verify, not as a specification.

## Runtime

| Line | Status on 2026-11-29 (from `nodejs/Release` `schedule.json`) | End of life |
| --- | --- | --- |
| 26 | Active LTS since 2026-10-28 | 2029-04-30 |
| 24 | Maintenance LTS since 2026-10-20 | 2028-04-30 |
| 22 | Maintenance LTS | 2027-04-30 |
| 20 | End of life | 2026-04-30 |
| 25 | End of life (odd lines are never LTS) | 2026-06-01 |

Rules:

- New server applications target the current **Active LTS** and declare the lowest line you actually test as `engines.node` (`">=22.12"`). Odd-numbered releases are never production runtimes.
- Pin the exact version in `.node-version` (and `.nvmrc` only if the team uses it). CI reads the same file with `actions/setup-node`'s `node-version-file`, so local, CI and the Dockerfile `FROM node:<line>-slim` agree.
- Test the oldest supported line and the newest LTS in CI when you publish a library; an application needs only the line it deploys.
- Developing on an end-of-life or odd-numbered Node hides incompatibilities. If the machine has one (this repository's authoring machine ran Node 25), still validate on the pinned LTS in CI or a container.
- ESM by default: `"type": "module"`. Use CommonJS only where an integration forces it, and say why in a comment.
- Bun and Deno are choices with a measurable reason (startup time, built-in tooling, edge target). Code written for Node does not automatically run there; list the Node-specific APIs it uses before claiming portability. See `deploy-cloudflare-workers.md` and `deploy-wasmer.md` for runtime-constrained targets.

## pnpm

| Practice | Command or setting | Why |
| --- | --- | --- |
| Pin the manager | `"packageManager": "pnpm@<exact>"` | Every contributor and CI run the same resolver. |
| Commit the lockfile | `pnpm-lock.yaml` | Reproducible installs. |
| Reproducible install | `pnpm install --frozen-lockfile` | Fails instead of rewriting the lockfile. On by default in CI environments. |
| Why is this here? | `pnpm why <pkg>` | Trace a transitive dependency. |
| What is stale? | `pnpm outdated` | Review; do not blindly apply. |
| Known vulnerabilities | `pnpm audit --audit-level high` | Add `--ignore-registry-errors` if a registry outage must not fail the build. |
| Registry signatures | `pnpm audit signatures` | Verifies ECDSA signatures for registries that publish keys. |
| Prune for containers | `pnpm --filter <name> deploy --prod <dir>` | Experimental; verify with your pnpm version before relying on it. |

Verified on pnpm 11.15.0 by running the commands: a stale lockfile fails `pnpm install --frozen-lockfile` with `ERR_PNPM_OUTDATED_LOCKFILE` and exit 1; a dependency with an install script fails the install with `ERR_PNPM_IGNORED_BUILDS` until you run `pnpm approve-builds`.

Settings live in `pnpm-workspace.yaml`, not the `pnpm` field of `package.json`, from pnpm 11 (pnpm 11 release notes). The npm registry's `latest` pnpm was 12.23.0 on this date, so confirm semantics against the major you pin. Do not create `pnpm-workspace.yaml` unless the project needs a workspace or a pnpm setting.

Never mix package managers in one repository. A stray `package-lock.json` or `yarn.lock` is a defect.

## Language and compiler compatibility

`latest` on the registry is not a safe default for the compiler. On 2026-11-29 `typescript@latest` was **7.0.2**, while `typescript-eslint@8.74.0` declares `typescript >=4.8.4 <6.1.0` and `tsdown` declares `^5 || ^6 || ^7`. Pinning `typescript` to `~6.0` is therefore the combination that satisfies a typed-lint setup today; moving to 7 means moving every tool that imports the TypeScript API at the same time.

Rule: before bumping a compiler, linter, bundler or test runner major, run `npm view <tool> peerDependencies engines` for every tool in the chain and bump together, in one pull request, with the full gate green.

## Quality toolchain

| Concern | Default | Version (2026-11-29) | Notes |
| --- | --- | --- | --- |
| Type checking | `tsc --noEmit` | 6.0.x with typescript-eslint, see above | Separate `tsconfig.build.json` keeps tests and fixtures out of the artefact. |
| Formatting | Prettier | 3.10.1 | One formatter only. |
| Linting | ESLint flat config + typescript-eslint | 10.16.0 / 8.74.0 | Type-aware rules (`no-floating-promises`, `no-misused-promises`) are the value; run with `--max-warnings 0`. |
| Dev execution | `tsx` | 4.23.15 | Development only; production runs the built output. |
| Build | See `build-release-ci.md` | | |
| Unused code and dependencies | `knip` | 6.49.0 | Run in CI; fix findings, do not mass-ignore. |
| Import cycles | `dependency-cruiser` (18.9.0) or `madge` (8.0.0) | | Fail CI on cycles between modules. |
| Git hooks | `husky` 9.1.7 + `lint-staged` 17.6.3 | | `lint-staged` 17 requires Node `>=22.22.1`. |
| Commit format | `@commitlint/cli` 21.3.0 | | Only where conventional commits drive releases. |
| Tests | See `testing.md` | | |

Hooks are a convenience for fast feedback, not a gate: they are bypassable. Staged-file checks on `pre-commit`; typecheck and unit tests on `pre-push`; CI is the authority.

### Prettier + ESLint or Biome

| Option | Choose it when |
| --- | --- |
| Prettier + ESLint + typescript-eslint | Default. You need type-aware lint rules, framework plugins (React, a11y, Next), or an ecosystem of shared configs. |
| Biome 2.6.9 | Greenfield, speed matters, and every rule you rely on exists in the pinned Biome version. Check specific rules (floating promises, framework plugins) before replacing ESLint; do not assume parity. |

Never run two formatters. With Prettier, add `eslint-config-prettier` so ESLint does not fight it.

## Logging and tracing

| Signal | Tool | Notes |
| --- | --- | --- |
| Logs | `pino` 10.4.0 (+ `pino-http` 11.0.0 for requests) | JSON to stdout in production; `pino-pretty` only in development. Configure `redact` for tokens, cookies, passwords. Never log request bodies wholesale. |
| Traces | `@opentelemetry/sdk-node` 0.301.2 (Node `>=22.15`), `@opentelemetry/auto-instrumentations-node` 0.83.1 | Initialise in a separate instrumentation file loaded before application code with `--import`, as in the official getting-started guide (e.g. `tsx --import ./instrumentation.ts app.ts`). ESM loader-hook details differ by instrumentation; confirm against the OpenTelemetry JS docs for the version you pin. |
| Metrics | Prometheus-compatible endpoint, if the platform scrapes it | Guard the endpoint; do not expose it publicly. |

Observability data is itself sensitive: apply the same redaction rules to traces and error reports as to logs. MCP servers using stdio must log to stderr only (`mcp-servers.md`).

## Choosing and adding dependencies

Before adding one, in this order:

1. Can the platform do it (`fetch`, `crypto.randomUUID`, `node:test` utilities, `structuredClone`, `AbortSignal.timeout`)?
2. Is it maintained? Check `npm view <pkg> time.modified`, open issue triage, release cadence.
3. What does it cost? `pnpm why`, transitive count, install scripts, native binaries, licence.
4. Does it overlap something already present? One validator, one HTTP client style, one date library.
5. Does it support your runtime and Node line (`engines`)?
6. Record the choice if it is significant (ADR; see `documentation-ai.md`).

## Supply chain

| Control | How |
| --- | --- |
| Deterministic installs | Lockfile + `--frozen-lockfile`; review lockfile diffs in pull requests |
| Install scripts | pnpm 11 blocks dependency build scripts unless allowed in `allowBuilds` (`strictDepBuilds`, `pnpm approve-builds` — setting names confirmed on pnpm.io/settings, behaviour confirmed by running pnpm 11.15.0). Approve deliberately and individually |
| Fresh-release delay | pnpm's `minimumReleaseAge` holds back newly published versions (pnpm 11 release notes describe a one-day default; confirm the unit and default on the settings page for your pnpm major) so a hijacked release is likely yanked before you resolve it |
| Vulnerabilities | `pnpm audit --audit-level high` in CI; fix by upgrading, use `overrides` only with a comment and a removal condition |
| Provenance | `pnpm audit signatures`; prefer packages published with provenance |
| Update automation | Renovate or Dependabot, grouped, with a delay: Dependabot's `cooldown` (`default-days`, `semver-major-days`; GitHub documents a 3-day default when unset) mirrors `minimumReleaseAge`. Never auto-merge majors |
| Unused dependencies | `knip` in CI |
| Secrets | Secret scanning in CI (`security.yml`); never commit `.env` |

## Quality commands

Every project defines these scripts and documents exactly these names in `README.md` and `AGENTS.md`:

```bash
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint            # eslint . --max-warnings 0
pnpm typecheck       # tsc --noEmit
pnpm test            # state in AGENTS.md what this runs
pnpm test:coverage   # enforces 81%
pnpm build
```

"Clean" means all of: no TypeScript errors; zero ESLint warnings; formatting unchanged; no unexplained `any`, `@ts-ignore` or `eslint-disable` (each needs a reason in a comment); no floating promises; no unused dependencies or exports flagged by knip; no module cycles; lockfile in sync. If a gate was not run, say so; do not report it as passing.

## Alternatives and trade-offs

| Choice | Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- | --- |
| Package manager | pnpm | Strict dependency graph, fast, workspaces, build-script policy | Phantom-dependency errors surface (a feature) | Default |
| | npm | Ships with Node | Flat `node_modules` hides undeclared imports | Constrained environments |
| | Bun | Fast install and runtime | Not identical to Node semantics | Targeting Bun on purpose |
| Updates | Renovate | Grouping, schedules, rich rules | Another service to configure | Many repositories or monorepos |
| | Dependabot | Built into GitHub | Fewer controls | One repository, simple needs |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `ERR_PNPM_OUTDATED_LOCKFILE` in CI | `package.json` changed without updating the lockfile | Run `pnpm install` locally, commit `pnpm-lock.yaml` |
| `ERR_PNPM_IGNORED_BUILDS` | A dependency has an install script pnpm 11 will not run unprompted | `pnpm approve-builds`, review, commit the resulting `allowBuilds` entry |
| Peer-dependency conflicts after a compiler bump | A tool's peer range excludes the new major | Check `npm view <tool> peerDependencies`; pin back or bump the chain together |
| `lint-staged` fails to start | Node older than its `engines` | Use the pinned LTS; align `.node-version` |
| Works locally, fails in CI | Different Node or pnpm | Pin both; read versions from `.node-version` and `packageManager` |
| Two formatters rewrite each other's output | Biome and Prettier both enabled | Remove one |

## Related references

- `testing.md` — runner, coverage and integration-test rules.
- `build-release-ci.md` — build tooling, Docker and the workflows that run these commands.
- `monorepo.md` — workspace settings and shared tool configuration.
- `typescript-standards.md` — the strict `tsconfig` flags and validation libraries.
- `security.md` — application-level controls beyond dependencies.
- `documentation-ai.md` — recording dependency decisions as ADRs.
