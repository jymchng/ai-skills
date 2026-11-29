# Build, Release and CI

How a TypeScript application becomes a verified artefact: which build tool, how to prove the artefact (not the dev server) works, how to package it in a container, and how GitHub Actions enforces the same gates you run locally.

Tool versions, action tags and commit SHAs were verified on **2026-11-29** (npm registry, `gh api`, `docker manifest inspect`). Re-resolve SHAs when you update an action; never copy them forward unchecked.

## Choosing the build tool

| Tool (version) | Use it for | Notes |
| --- | --- | --- |
| `tsc` alone | Type-checking; libraries that ship plain JS + `.d.ts` with no bundling | `tsc --noEmit` is always the type gate, whatever builds the output. |
| `tsup` 9.0.0 | Node services and CLIs bundled from `src/` | Needs Node `^22.18 \|\| ^24.11 \|\| >=26`. Mature, `esbuild`-based. |
| `tsdown` 0.23.7 | Libraries (dual ESM/CJS, `.d.ts`, `publint`/`attw` checks) | Pre-1.0: pin exactly, read changelogs. Declares `typescript ^5 \|\| ^6 \|\| ^7`. |
| `vite` 8.4.0 | Browser applications, library mode for UI packages | Node `^20.19 \|\| >=22.12`. |
| Framework build (Next, SvelteKit, Nuxt, Astro) | Full-stack web apps | Do not add a second bundler on top of a framework's own pipeline. |

Rule: one build tool per deployable. A tool with no reason to exist is a dependency to maintain.

Separate configurations keep the artefact clean: `tsconfig.json` for editor and type-check (includes tests), `tsconfig.build.json` for the artefact (excludes `tests/`, fixtures, `*.test.ts`).

## Build validation

Type-checking passing is not "the build works". Validate the artefact:

1. `pnpm typecheck && pnpm build` — both must exit 0 on their own, not through a pipe.
2. **Run the built output**, not `tsx`: `node dist/index.js` with production-like env, then hit `/health`. This catches missing runtime files, wrong module format, unresolved path aliases and dev-only dependencies imported in production code.
3. Confirm no development files shipped: inspect `dist/` and, for packages, `pnpm pack --dry-run`.
4. Source maps: ship them if you run with `--enable-source-maps` so stack traces are usable; never expose them publicly for browser bundles you consider sensitive.
5. For published libraries, check the `exports` map resolves for both ESM and CJS consumers (`publint`, `@arethetypeswrong/cli`).
6. Test against each runtime you claim to support; a Node build is not evidence for Workers or Bun.

## Versioning and changelog

- Use Semantic Versioning wherever consumers depend on an interface (library API, HTTP API version, CLI flags). A private, continuously deployed service may version by commit and still keep a `CHANGELOG.md` of user-visible changes.
- Keep `CHANGELOG.md` in a Keep-a-Changelog layout (Added / Changed / Fixed / Security) with an `Unreleased` section.
- Releases are driven by an annotated tag `vX.Y.Z`. The release workflow fails unless the tag equals `package.json` `version` and the changelog has a heading for it.
- Monorepos: use per-package versions with Changesets (`@changesets/cli` 3.1.0) or a single synchronised version; decide once (`monorepo.md`).

## Docker

```dockerfile
# syntax=docker/dockerfile:1
# Use the Active LTS line from .node-version, and the exact pnpm from package.json "packageManager".
FROM node:26-slim AS base
WORKDIR /app
ENV HUSKY=0
RUN npm install --global pnpm@11.15.0

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json tsup.config.ts ./
COPY src ./src
RUN pnpm build

FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod

FROM node:26-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist/index.js"]
```

`node:26-slim`, `node:26-alpine` and `node:24-slim` image manifests exist (verified). Adjust file names to the project.

| Requirement | How |
| --- | --- |
| Multi-stage, small runtime | Build tools and dev dependencies stay in earlier stages. |
| Non-root | `USER node` (the official image ships that user); `--chown` copied files. |
| Signals and graceful shutdown | Exec-form `CMD ["node", ...]` so Node is PID 1 and receives `SIGTERM`; the app closes server and pools on it. Add `--init` or `tini` only if the app spawns children. |
| Health | `HEALTHCHECK` against a liveness endpoint that does not call dependencies; readiness is separate. |
| Reproducible | Install the pinned pnpm explicitly instead of relying on a shim the image may or may not ship; `--frozen-lockfile` everywhere. Copy `pnpm-workspace.yaml` so build-script policy (`allowBuilds`) applies. |
| Husky | `ENV HUSKY=0` — documented way to skip hook installation in Docker/CI. |
| No secrets | Never `ARG`/`ENV` a secret; use BuildKit secret mounts at build and runtime injection at deploy. |
| Small context | `.dockerignore` excludes `node_modules`, `.git`, `.env*`, `coverage`, `dist`. |
| Scanned | Scan the built image (Trivy) in the security workflow. |

Document in `docs/deployment.md`: required environment variables, how migrations run (a separate job or entrypoint step, never an implicit side effect of every replica starting), health endpoints, resource requests, graceful-shutdown timeout, reverse-proxy assumptions. Static or frontend-only apps deploy to static hosting or a CDN; do not containerise them without a reason.

## GitHub Actions

Three workflows, each with `permissions` set to the minimum, `concurrency`, and `timeout-minutes` on every job.

| Workflow | Triggers | Jobs |
| --- | --- | --- |
| `ci.yml` | `pull_request`, `push` to default branch | quality (format, lint, typecheck, knip), test (PostgreSQL service, migrations, `test:coverage`), build (artefact + Docker build) |
| `security.yml` | `pull_request`, weekly `schedule` | dependency review, `pnpm audit --audit-level high`, CodeQL, secret scan, container scan |
| `release.yml` | tag `v*.*.*` (and manual dispatch with confirmation) | verify tag/version/changelog, rebuild and retest, publish package or image, attest provenance, deploy via a protected `environment` |

Pinned actions (full commit SHA, tag in a comment) — verified 2026-11-29:

| Action | Tag | SHA |
| --- | --- | --- |
| `actions/checkout` | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-node` | v7.1.0 | `949feb2413d6458794dcd2491c4babbbce0c15c1` |
| `pnpm/action-setup` | v6.1.1 | `73e46992e05b19abd31f2f3c20e0e7370d762115` |
| `actions/upload-artifact` | v7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
| `actions/dependency-review-action` | v5.0.1 | `bbc44d14a204704ccc493733616cd1e93a0321ec` |
| `github/codeql-action` | v4.39.5 | `915412ff23e8b7659517e607487dbeae018f2934` |
| `aquasecurity/trivy-action` | v0.36.0 | `ed142fd0673e97e23eac54620cfb913e5ce36c25` |
| `docker/setup-buildx-action` | v4.4.1 | `f87e5991a6d7451dcb8d9637bfbc97413f497069` |
| `docker/build-push-action` | v7.4.0 | `c3c9e263c25d99ce0380d002d59b67737d91b0dc` |
| `docker/login-action` | v4.8.0 | `8aa5831fb8d48d8f76594c7ddde61ae58019f550` |
| `actions/attest-build-provenance` | v4.2.2 | `4d101475d8b20a2381f78447822ac1eab6504dd8` |

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    services:
      postgres:
        image: postgres:17
        env: { POSTGRES_PASSWORD: postgres, POSTGRES_DB: app_test }
        ports: ["5432:5432"]
        options: >-
          --health-cmd "pg_isready -U postgres" --health-interval 5s
          --health-timeout 5s --health-retries 10
    env:
      TEST_DATABASE_URL: postgresql://postgres:postgres@127.0.0.1:5432/app_test
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with: { persist-credentials: false }
      - uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with: { node-version-file: .node-version, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm db:migrate
      - run: pnpm test:coverage
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        if: ${{ !cancelled() }}
        with: { name: coverage, path: coverage/, retention-days: 7 }
```

`pnpm/action-setup` reads `packageManager` from `package.json` (input `package_json_file`), and `actions/setup-node` accepts `node-version-file` and `cache` (inputs read from each action's `action.yml` at the pinned SHA). The `postgres:17` image tag is an example; match production's major version.

Rules:

- **Same gates as local.** CI runs the commands in `AGENTS.md`; there is no CI-only trick.
- **Frozen lockfile, always.** Never `--no-frozen-lockfile` in CI.
- **Required checks never skip.** No `continue-on-error` on a required job; no `if:` that silently omits integration tests; no path filters on a required check unless a companion job reports success when filtered out (otherwise a required check that never runs blocks the merge forever).
- **Untrusted pull requests get no secrets and no deployment.** Use `pull_request`, not `pull_request_target`, for code from forks; never check out and run fork code with a privileged token; deploy only from the default branch or a tag, behind a protected `environment` with required reviewers; prefer OIDC federation to long-lived cloud tokens. Never echo secrets; GitHub masks secrets but not transformed values.
- **Pin by SHA, update deliberately.** Renovate or Dependabot proposes SHA bumps; review them like dependency upgrades.
- **Secret scanning.** `gitleaks/gitleaks-action` (v3.0.0) requires a free `GITLEAKS_LICENSE` secret for organisation-owned repositories (its README, 2026-11-29); alternatively run the Gitleaks or TruffleHog CLI in a step. Choose one and keep it working.

## Alternatives and trade-offs

| Choice | Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- | --- |
| Bundler for services | tsup | Simple, proven | Engines floor is recent | Default for Node services |
| | `tsc` + run from `dist/` | No bundler | Slower start, node_modules at runtime | Small services |
| Image base | `node:<lts>-slim` | glibc, fewest surprises with native modules | Larger than alpine | Default |
| | `node:<lts>-alpine` | Small | musl differences can break native addons | No native dependencies |
| CI platform | GitHub Actions | Native to the repository, rich ecosystem | Supply-chain care required | Default |
| | Existing platform | No migration | Different pinning model | The project already uses it |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Works with `tsx`, fails from `dist/` | Path aliases or `.ts` extensions not resolved by the build, dev-only import | Run the built output in CI; fix imports |
| Container exits immediately | Env validation failed at startup | Read the log line naming the variable |
| `docker stop` takes 10 s | App ignores `SIGTERM` or Node is not PID 1 (shell-form `CMD`) | Exec-form `CMD`, handle the signal |
| Required check stuck "Expected" | Path filter or `if:` skipped the job | Always run it, or add a passing companion job |
| `ERR_PNPM_IGNORED_BUILDS` in the image | Build-script policy not copied | Copy `pnpm-workspace.yaml`; approve via `pnpm approve-builds` |
| Husky error during `--prod` install | `prepare` runs `husky`, a dev dependency | `ENV HUSKY=0` |
| Coverage upload missing after failure | Step skipped on failure | `if: ${{ !cancelled() }}` |

## Related references

- `testing.md` — what `test:coverage` enforces and why integration tests never skip.
- `tooling-dependencies.md` — Node and pnpm pinning, audit, update automation.
- `monorepo.md` — task orchestration and per-package releases.
- `security.md` — what the security workflow is protecting.
- `deploy-wasmer.md`, `deploy-cloudflare-workers.md` — deploy jobs for those targets.
- `documentation-ai.md` — keeping `docs/deployment.md` and `AGENTS.md` commands true.
