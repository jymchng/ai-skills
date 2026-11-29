# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Copilot, Cursor, Gemini, …) working
in this repository. It is the authoritative copy: `CLAUDE.md`, `GEMINI.md` and
`.github/copilot-instructions.md` only point here. If you change a command or a rule,
change it here and nowhere else.

## What this project is

A production-ready HTTP API in TypeScript: Fastify 5 + Zod validation + Drizzle ORM on
PostgreSQL, with structured logging, a typed error model, graceful shutdown, an OpenAPI
document, a Docker image and CI. The `projects` module is a complete worked example
(CRUD, cursor pagination, unique constraint, tests); copy its shape for new modules.

Stack: Node.js LTS (see `.node-version`), pnpm, ESM, TypeScript (strict), Fastify,
fastify-type-provider-zod, Zod 4, Drizzle ORM + drizzle-kit, postgres.js, pino, Vitest,
ESLint (typescript-eslint, type-aware), Prettier, tsup, tsx.

## Commands

Install once, then run these. They are the real scripts in `package.json`.

```bash
pnpm install --frozen-lockfile    # reproducible install; never use npm or yarn here
docker compose up -d db           # PostgreSQL 18 on :5432 (creates app and app_test)

pnpm format:check                 # Prettier (use `pnpm format` to fix)
pnpm lint                         # ESLint, type-aware, zero warnings tolerated
pnpm typecheck                    # tsc --noEmit
pnpm test:unit                    # no database needed
pnpm test:integration             # needs TEST_DATABASE_URL (see .env.example); fails if unset
pnpm test:coverage                # unit + integration, enforces 81% on every metric
pnpm build                        # type-checks the build config, then bundles with tsup
pnpm check                        # all of the above, in CI order

pnpm dev                          # watch mode with pretty logs (reads .env if present)
pnpm start                        # run the built server (dist/index.js)
pnpm db:generate                  # create a migration after editing the schema
pnpm db:migrate                   # apply migrations (from source)
pnpm db:migrate:built             # apply migrations (from dist, as in the image)
pnpm audit:prod                   # high/critical advisories in production dependencies
```

Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test:coverage && pnpm build`
before saying a change is done, and read each command's own exit code. Never pipe a gate
through `head` or `tail`: the pipeline reports the last command's status, so a failing
gate looks green.

## Repository layout

```text
src/index.ts                 process entry: config -> logger -> app -> signals (excluded from coverage)
src/app.ts                   buildApp(deps, config): Fastify instance, plugins, routes, error handling
src/config/env.ts            the only reader of process.env; Zod-validated Env
src/bootstrap/               composition root (dependencies.ts), lifecycle (application.ts), shutdown.ts
src/errors/                  AppError hierarchy, error envelope schema, Fastify error handler
src/infrastructure/database/ schema.ts (Drizzle tables), client.ts (pool), migrate.ts, errors.ts
src/modules/<name>/          one directory per business capability (see below)
src/observability/logger.ts  pino factory with redaction
src/shared/                  logger interface, pagination helpers
scripts/migrate.ts           CLI entry for migrations (bundled to dist/migrate.js)
migrations/                  generated SQL + journal; committed, never edited by hand
tests/{unit,integration,fixtures,factories}
docs/                        architecture, development, testing, deployment, adr/
```

A module (`src/modules/projects/`) has: `types.ts` (domain types, no framework),
`schemas.ts` (Zod HTTP contracts), `errors.ts`, `repository.ts` (port + Drizzle
implementation), `service.ts` (business rules), `handlers.ts` (HTTP shape <-> domain),
`routes.ts` (Fastify routes), `index.ts` (the only import surface other code may use).

## Architectural rules (1-3 are enforced by `tests/unit/architecture.test.ts`)

1. No circular imports under `src/`.
2. `service.ts`, `types.ts`, `schemas.ts`, `errors.ts`, `handlers.ts` never import
   `fastify`, `drizzle-orm`, `postgres`, `pino` or anything under `infrastructure/`.
3. Only `repository.ts` files, `bootstrap/dependencies.ts` and `infrastructure/` touch
   `infrastructure/database`.
4. Wiring is explicit constructor/argument passing in `bootstrap/dependencies.ts`. Do not
   add a DI container, a service locator or module-level mutable state.
5. Nothing else reads `process.env`; add a variable to `EnvSchema`, `.env.example` and the
   docs in the same change.

## TypeScript and validation rules

- `strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`. Never relax them to make code compile.
- No `any`, no `@ts-ignore`/`@ts-expect-error` without a comment that says why. Prefer
  `unknown` and narrow. Non-null assertions are for tests only.
- Every value crossing a boundary is parsed with Zod: request bodies, params, query,
  environment, pagination cursors. A TypeScript type does not validate runtime data.
- Domain identifiers are branded (`ProjectId`); create them only at trust boundaries.
- Responses are produced through response schemas; return domain data mapped to the
  schema, never a raw database row.

## Errors, logging and security

- Throw `AppError` subclasses (`NotFoundError`, `ConflictError`, …) for expected failures,
  with a message that is safe to show. Anything else becomes a generic 500; stack traces
  and driver messages are logged, never returned.
- Log with the request-scoped logger (`request.log`) or an injected `Logger`. No
  `console.*` (lint error). Never log credentials; extend `REDACTED_PATHS` when you add a
  secret-bearing field.
- All SQL goes through Drizzle (parameterised). Raw `sql` fragments must interpolate values
  with `${}` placeholders, never string concatenation.
- Enforce invariants in the database too (unique, check constraints) and map the violation
  to a domain error in the repository.
- Keep CORS, authentication and rate limiting out until the product needs them, and when it
  does, add them as Fastify plugins registered in `buildApp`, with tests for the negative
  paths (no token, wrong tenant, over the limit).

## Tests

- Unit tests (`tests/unit`) use the in-memory repository in `tests/fixtures` and
  `app.inject`; no network, no database.
- Integration tests (`tests/integration`) use a real PostgreSQL via `TEST_DATABASE_URL`,
  truncate their tables, and run serially. They must never be made to skip when the
  database is missing.
- Add a test for the failure path as well as the success path. Coverage must stay at or
  above 81% on lines, branches, functions and statements; do not add real logic to the
  coverage exclusions to hit the number.
- Prefer deterministic tests: inject the clock (`now`), no sleeps, no execution-order
  dependencies.

## Database and migrations

1. Edit `src/infrastructure/database/schema.ts`.
2. `pnpm db:generate` and read the SQL it wrote into `migrations/`.
3. `pnpm db:migrate`, then run the integration tests.

Never edit a migration that has been applied anywhere. Changes that need a backfill or a
non-null column on a populated table go in two deploys. Timestamps are `timestamp(3)` so
JavaScript `Date` values round-trip exactly (cursor pagination depends on it).

## Git and documentation

- Conventional, imperative commit subjects; one logical change per commit.
- Update `README.md`, `docs/` and this file in the same change as the code they describe.
  Only document commands that exist in `package.json`.
- Do not edit generated output (`migrations/meta/*`, `dist/`, `coverage/`, `pnpm-lock.yaml`
  by hand).
- Never commit `.env`, credentials or production data.

## When something is unclear

Read `docs/architecture.md`, then the `projects` module, then ask. Do not invent
configuration variables, scripts or endpoints that are not in the repository.
