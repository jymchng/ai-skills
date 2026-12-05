# typescript-application

A Claude Code skill for building production-grade TypeScript applications: Node.js APIs,
MCP servers, Cloudflare Workers and Wasmer Edge apps, background workers and monorepos. It
combines an agent-facing workflow (`SKILL.md`), sixteen on-demand references, and three
runnable templates.

The skill is deliberately opinionated about quality gates, not about frameworks. Its defaults
are strict TypeScript, runtime validation at every boundary, pnpm + ESM, Vitest with an 81%
coverage floor, SHA-pinned GitHub Actions and AI-agent documentation (`AGENTS.md`,
`CLAUDE.md`). Framework choice follows the application: Fastify, Hono or NestJS for
services; Workers for edge; an existing project's conventions always win.

## 1. Requirements

| Requirement | Why |
|---|---|
| Claude Code, or any runtime that discovers `SKILL.md` | The skill is discovered from `typescript-application/SKILL.md`; nothing is installed for the skill itself. |
| Node.js LTS (templates pin `26`, engines `>=24`) | Pinned in each template's `.node-version`. Node 25 and other non-LTS lines work locally but are not a deployment target. |
| pnpm 11 | Each template sets `packageManager`; pnpm 11 also needs the `allowBuilds` entries kept in `pnpm-workspace.yaml`. |
| Docker | Backend template: local PostgreSQL and the image build. MCP template: the image build. |
| PostgreSQL 18 | Backend integration tests run against a real database via `TEST_DATABASE_URL`; they fail, rather than skip, without it. |
| Wrangler / Wasmer CLI | Only for the worker template's dry-run builds and `wasmer:check`. Neither is needed for the other templates. |

## 2. Install

```bash
# user-level skills
cp -R typescript-application ~/.claude/skills/

# or project-level
mkdir -p .claude/skills && cp -R typescript-application .claude/skills/
```

## 3. Invocation

```
/typescript-application scaffold a Fastify API with PostgreSQL and CI
/typescript-application write an MCP server that exposes our ticket search
```

Natural-language requests that match the `description` also trigger it: scaffolding or
reviewing a TypeScript/Node service, writing an MCP server, deploying TypeScript to
Cloudflare Workers or Wasmer, or setting up TypeScript tooling, tests, CI or `AGENTS.md`.

## 4. What it produces

| Template | What you get |
|---|---|
| `templates/typescript-application/` | Fastify 5 + Zod 4 API on PostgreSQL with Drizzle migrations, a complete `projects` CRUD module (cursor pagination, typed errors), `/health` and `/ready`, graceful shutdown, pino logging with redaction, OpenAPI, Dockerfile and compose file, three GitHub workflows, ADR, and architecture/development/testing/deployment docs. |
| `templates/typescript-mcp-server/` | MCP server on the v2 TypeScript SDK with stdio and Streamable HTTP entry points sharing one `createServer()`, tools with structured output, a resource, a prompt, bearer-token authorization for the HTTP transport, stderr-only logging, a Dockerfile, CI, and ten `docs/mcp/*.md` pages. |
| `templates/typescript-worker/` | Hono + Zod API for Cloudflare Workers with typed bindings, staging/production `wrangler.jsonc` environments, Node and workerd tests, and a Wasmer Edge package manifest checked with `wasmer package build --check`. |

Every template ships `AGENTS.md` (authoritative), a thin `CLAUDE.md` importing it, a
committed lockfile, strict `tsconfig.json`, ESLint, Prettier, and Vitest thresholds of 81%.
There is **no** frontend, CLI or desktop template: `references/frontend.md`,
`architecture.md` and `async-concurrency.md` give guidance only.

References (`references/`): architecture, typescript-standards, backend-api, persistence,
security, oauth-pkce, async-concurrency, frontend, testing, performance, tooling-dependencies,
build-release-ci, monorepo, documentation-ai, mcp-servers, deploy-cloudflare-workers,
deploy-wasmer.

## 5. Limitations

- Versions, CLI flags and config schemas reflect what was checked on 2026-11-29. Wasmer,
  Cloudflare and the MCP SDK change quickly; each reference says what it verified and
  when. Re-check before relying on a command.
- TypeScript is pinned to 6.0.x in the templates because `typescript-eslint` did not yet
  accept TypeScript 7 when they were written. Revisit when it does.
- The Wasmer path is the least proven: the manifest is syntax-checked, but the worker has
  not been run on Wasmer Edge, and Wasmer's own WinterJS runtime is flagged as deprecated
  upstream in favour of a successor.
- The templates demonstrate patterns; they are not a product. Authentication on the backend
  template is intentionally left out (the docs say where it goes); the MCP template ships a
  bearer-token example, not a full OAuth server. `references/oauth-pkce.md` is guidance for
  implementing a flow by hand — it is not code that ships in any template, and no template's
  OAuth path was exercised against a live provider.
- Multi-region, sharded and serverless-per-tenant database designs are out of scope.

## 6. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `pnpm install` fails with ignored build scripts | pnpm 11 blocks install scripts unless allowed. Keep the `allowBuilds` entries in `pnpm-workspace.yaml`. |
| Integration tests fail with a missing database | By design: set `TEST_DATABASE_URL` (see the backend `.env.example`) after `docker compose up -d db`. They never skip. |
| `typescript-eslint` rejects the installed TypeScript | The templates pin TypeScript to 6.0.x; do not upgrade past what `typescript-eslint` supports. |
| MCP stdio client sees garbage or hangs | Something wrote to stdout. Use the injected logger (stderr); `no-console` and a test guard this. |
| A gate looks green but CI is red | A gate was piped through `tail` or `head`, which hides the exit code. Run the bare command. |
| `git status` shows `node_modules` or `dist` | Validate from a copy; a symlinked `node_modules` is not matched by `node_modules/` in `.gitignore`. |

## 7. Development and validation

The skill itself is static content plus three templates. Structural checks run with:

```bash
python3 -m unittest discover -s tests -v
```

They verify that `SKILL.md` links every reference and every link resolves, that each
template has its required files, strict compiler flags, 81% thresholds, pinned workflow
actions, non-root multi-stage Dockerfiles, documented `pnpm` commands that exist, and that no
machine-specific strings shipped. They do not install or run anything.

What was actually executed on 2026-11-29, each gate on its own with its own exit code, from
clean copies of the templates:

- **Backend** — `pnpm install --frozen-lockfile`, `format:check`, `typecheck`, `test:unit`,
  `test:integration` against a real PostgreSQL, `test:coverage` (statements 97.23%,
  branches 91.74%, functions 97.84%, lines 97.20%), `build`, `audit:prod`, `db:migrate:built`
  and `docker build` all exited 0. `lint` failed on the first full pass (a type-inference
  error in one test file); after the fix, `install`, `format:check`, `lint`, `typecheck` and
  `test:unit` were re-run and exited 0, and the integration, coverage, build and Docker steps
  were not repeated. A CRUD round trip and SIGTERM shutdown against the built server were
  exercised on an earlier pass of the same source.
- **MCP server** — `install`, `format:check`, `lint`, `typecheck`, `test:coverage` (207
  tests; statements 96.67%, branches 93.65%, functions 96.82%, lines 96.63%) and `build`
  exited 0, including a real spawn of the built stdio server. The MCP Inspector CLI (stdio
  and an HTTP `tools/call`) and the Docker image (healthy, non-root, `/health` 200,
  unauthenticated `/mcp` 401) ran on an earlier clean copy of the same source and were not
  repeated in the final pass.
- **Worker** — `install`, `format:check`, `lint`, `typecheck`, `test:coverage` (56 tests: 53
  in Node, 3 inside workerd; statements 96.96%, branches 84.81%, functions 100%, lines
  96.85%), `build` and `build:staging` (`wrangler deploy --dry-run`), `build:wasmer`,
  `wasmer:check` (a deliberately broken manifest fails it), and a local `wrangler dev` smoke
  test exited 0.

What was **not executed**: any real deployment to Cloudflare or Wasmer Edge; the worker under
the Wasmer runtime; the GitHub Actions workflows on GitHub (they are pinned and structurally
checked, never run); `npm publish`; a real OAuth authorization server for the MCP template;
MCP clients other than the Inspector and the SDK client; end-to-end browser tests (no
template has a frontend); Windows. The `references/` code samples in `typescript-standards.md`,
`backend-api.md`, `security.md`, `async-concurrency.md` and `persistence.md` were
type-checked under the strict flags, but nothing there ran against a live database,
authorization server or browser.
