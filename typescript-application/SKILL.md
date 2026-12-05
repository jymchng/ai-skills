---
name: typescript-application
description: "Build, review and harden production-grade TypeScript applications: Node.js APIs and services, MCP servers, Cloudflare Workers and Wasmer Edge apps, background workers, CLIs and pnpm monorepos. Enforces strict tsconfig, runtime validation at every boundary (Zod), pnpm + ESM, Vitest with an 81% coverage gate, ESLint/Prettier, Docker, SHA-pinned GitHub Actions and AI-agent docs (AGENTS.md/CLAUDE.md). Ships three templates (Fastify + Drizzle + PostgreSQL backend, MCP server over stdio and Streamable HTTP, Hono worker) plus references for security, persistence, concurrency, testing and deployment. Use when asked to start, scaffold, review, harden or deploy a TypeScript/Node service, write an MCP server, deploy TypeScript to Cloudflare Workers or Wasmer, or set up TypeScript tooling, tests, CI or AGENTS.md. Not for Next.js SaaS products: use webapp-project."
---

# TypeScript application engineering

Produce TypeScript that is type-safe, tested, secure, observable and deployable — not
JavaScript with annotations. Types vanish at runtime, so every untrusted boundary is
validated. Pick the smallest architecture that satisfies the real requirements; no project
needs every capability in this skill.

## Preflight — inspect before you decide

For an existing repository, read before writing anything:

```bash
ls -1                                  # layout, workspace files, lockfile
sed -n 1,120p package.json             # real scripts, engines, dependencies
cat tsconfig*.json                     # strictness actually enabled
ls .github/workflows 2>/dev/null       # the gates CI enforces
git log --oneline -10                  # commit conventions
```

Preserve the project's established framework and conventions; do not swap stacks to match
this skill's defaults. For a new project, ask only what changes the architecture: kind of
application, runtime/deploy target, persistence, authentication, multi-tenancy, background
work, existing constraints.

## What to build from

| Request | Start from | Read |
|---|---|---|
| HTTP API or service on Node with PostgreSQL | `templates/typescript-application/` | `architecture.md`, `backend-api.md`, `persistence.md` |
| MCP server (local stdio or remote HTTP) | `templates/typescript-mcp-server/` | `mcp-servers.md` |
| Edge / serverless HTTP on Cloudflare Workers or Wasmer Edge | `templates/typescript-worker/` | `deploy-cloudflare-workers.md`, `deploy-wasmer.md` |
| Browser app or full-stack framework | no template — guidance only | `frontend.md`, `architecture.md` |
| CLI, desktop (Electron/Tauri), queue worker | no template — guidance only | `architecture.md`, `async-concurrency.md` |
| Several apps/packages in one repo | no template — guidance only | `monorepo.md` |

Three templates exist because those are the categories that differ substantially; the skill
does not pretend to ship frontend, CLI or desktop scaffolds. Copy a template out, then
change it — every file in a template is expected to run once copied.

## Operating rules (non-negotiable)

1. **Strict TypeScript, never weakened to make code compile.** Flags are in
   `references/typescript-standards.md`; any relaxation is justified in writing.
2. **No `any`, no unexplained assertions or non-null `!`.** Use `unknown` and narrow.
3. **Validate every external input at the boundary:** request bodies, params, env vars,
   CLI args, webhook payloads, queue messages, DB JSON, third-party responses, uploads.
   A type annotation is not validation.
4. **Errors are handled deliberately:** typed application errors, no swallowed rejections,
   no floating promises, no stack traces or internals sent to clients.
5. **Bound everything async:** timeouts, concurrency limits, cancellation. Critical work
   never rides a fire-and-forget promise or an in-memory queue.
6. **Authorization is enforced server-side next to the operation;** tenant identity never
   comes from the client. Never hand-roll auth protocols or password hashing.
7. **Secrets never enter source, logs, bundles or tool output.** Config is parsed once,
   fails fast, and `.env.example` documents it. Never invent configuration variables.
8. **One package manager (pnpm), committed lockfile, frozen installs in CI.** Add a
   dependency only with a reason; prefer platform APIs for trivial needs.
9. **Coverage floor is 81% on lines, functions, branches and statements, enforced in CI.**
   Reach it by testing behaviour, not by excluding logic or asserting trivia. Required
   tests never skip silently.
10. **Never claim a command passed without running it,** and never claim a coverage number
    you did not measure. Report what could not be executed.
11. **No placeholder code in templates or deliverables;** documentation describes what the
    code does now. Never invent CLI flags, manifest fields or client-config schemas —
    check the current official docs for Wasmer, Cloudflare and MCP before writing them.
12. **Keep diffs reviewable and update the docs** (`README.md`, `AGENTS.md`, ADRs) in the
    same change that alters architecture or commands.

## Workflow

### Phase 1 — Understand
Classify the application and its runtime, then settle persistence, auth, tenancy,
background work, deploy target and constraints. Reuse the existing architecture where one
exists. Detail: `references/architecture.md`.

### Phase 2 — Research and assess
Existing project: read `package.json`, workspace config, tsconfig, dependency list, module
boundaries, tests, coverage, CI, security setup, and note debt. New project: choose runtime,
framework, validation and test tooling from official documentation and the npm registry
(`npm view <pkg> version`), not memory. Dependency choices follow
`references/tooling-dependencies.md`.

### Phase 3 — Plan
Write a short plan: architecture, module boundaries, data model, API contracts, security,
testing, observability, build/release, deployment, assumptions and risks. Do not start a
large build without agreed boundaries.

### Phase 4 — Implement incrementally
For each component: define responsibility and interface, validate its inputs, implement,
handle failure paths, test, document non-obvious decisions, run the quality checks. Prefer
composition and explicit dependency wiring over containers or globals.

### Phase 5 — Validate
Run the applicable gates from a clean checkout and read the exit codes:

```bash
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:coverage
pnpm build
```

Add database integration tests, E2E, security checks, the Docker build, migration checks and
a run of the production artifact when they apply. Do not pipe gate commands through `tail`
or `head` without `set -o pipefail` — the pipe masks the real exit code.

### Phase 6 — Review
Check type safety, correctness, runtime compatibility, module boundaries, error handling,
async behaviour, security, data integrity, performance, observability, deployability and
docs. Compiling is not completion.

### Phase 7 — Report
State what was implemented and why; files and dependencies changed; tests run; the measured
coverage; type, lint, build and audit results; deployment readiness; known limitations and
remaining work. Separate verified results from assumptions.

## Deployment targets

Choose the target before the architecture hardens: Cloudflare Workers and Wasmer Edge are
stateless, ephemeral runtimes that are **not** a Node.js server — no long-lived process,
no durable local disk, restricted Node APIs, and no raw TCP database drivers on Workers.
Assess compatibility first (`references/deploy-cloudflare-workers.md`,
`references/deploy-wasmer.md`); containers (`references/build-release-ci.md`) remain the
default for conventional Node services. Deploy only when the user asks, never from an
untrusted pull request, and verify the live URL rather than trusting a zero exit code.

## Reference index

| Reference | Read it when |
|---|---|
| `references/architecture.md` | Classifying the project, choosing a framework, laying out modules, wiring dependencies. |
| `references/typescript-standards.md` | Setting tsconfig, designing types, validating input, parsing config, serialising data. |
| `references/backend-api.md` | Designing HTTP routes, the error model, OpenAPI, pagination, idempotency. |
| `references/persistence.md` | Choosing a data layer, designing schema, writing migrations and transactions. |
| `references/security.md` | Authentication, authorization, tenancy, browser security, OWASP controls. |
| `references/oauth-pkce.md` | Implementing an authorization-code + PKCE flow by hand, for a provider no library ships, or owning the token/refresh lifecycle yourself. |
| `references/async-concurrency.md` | Promises, concurrency limits, the event loop, cancellation, background jobs. |
| `references/frontend.md` | Building a browser or full-stack UI: state, data fetching, accessibility. |
| `references/testing.md` | Test strategy, the 81% gate, integration and security tests, flake policy. |
| `references/performance.md` | Measuring and tuning backend or frontend performance. |
| `references/tooling-dependencies.md` | Runtime pinning, pnpm, lint/format stack, dependency and supply-chain review. |
| `references/build-release-ci.md` | Build tooling, versioning, Docker, GitHub Actions workflows. |
| `references/monorepo.md` | pnpm workspaces, Turborepo/Nx, package boundaries and exports. |
| `references/documentation-ai.md` | README/ADRs and AGENTS.md/CLAUDE.md for human and agent contributors. |
| `references/mcp-servers.md` | Building, securing, testing or shipping an MCP server. |
| `references/deploy-cloudflare-workers.md` | Targeting Cloudflare Workers with Wrangler. |
| `references/deploy-wasmer.md` | Targeting Wasmer Edge. |

## Definition of done

- [ ] Strict `typecheck`, `lint` and `format:check` pass with no unexplained suppressions.
- [ ] All external input and configuration validated; no unexplained `any`.
- [ ] Unit and integration tests pass; coverage measured at ≥ 81% on all four metrics.
- [ ] Production build succeeds and the built artifact (not just dev mode) was run.
- [ ] Authentication/authorization and tenant isolation tested where they apply.
- [ ] Migrations tested against a real database where persistence applies.
- [ ] Dockerfile builds (server apps); CI mirrors the local gates with pinned actions.
- [ ] `AGENTS.md`, `README.md` and deployment docs match the real commands and layout.
- [ ] Anything not executed is listed as not executed, with the reason.

## When not to use this skill

- A Next.js SaaS with auth, billing and multi-tenant dashboards — use `webapp-project`.
- A one-off script or snippet that needs no project structure.
- Reviewing or fixing a small bug in a codebase whose conventions already differ — follow
  that codebase and borrow only the relevant reference.
- Non-TypeScript services (Python, Rust, Go).
