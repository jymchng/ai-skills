# typescript-application

A production-ready TypeScript HTTP API: **Fastify 5**, **Zod 4** validation, **Drizzle ORM**
on **PostgreSQL**, structured **pino** logging, a typed error model, graceful shutdown, an
OpenAPI document, a hardened Docker image and CI. The `projects` module is a complete,
tested example (create, read, update, delete, cursor pagination, unique constraint) that new
modules are copied from.

Rename the package in `package.json` and `SERVICE_NAME` in `.env.example`, replace the
`projects` module with your own, and keep the structure.

## Stack

| Concern    | Choice                                                                            |
| ---------- | --------------------------------------------------------------------------------- |
| Runtime    | Node.js LTS (`.node-version`), ESM                                                |
| Language   | TypeScript 6, strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`    |
| HTTP       | Fastify 5 with `fastify-type-provider-zod`, `@fastify/helmet`, `@fastify/swagger` |
| Validation | Zod 4 (requests, responses, environment, pagination cursors)                      |
| Database   | PostgreSQL 18, Drizzle ORM, drizzle-kit migrations, postgres.js                   |
| Logging    | pino, JSON lines, secret redaction, request ids                                   |
| Tests      | Vitest 5 (unit + integration), V8 coverage, 81% threshold                         |
| Quality    | ESLint (type-aware typescript-eslint), Prettier, `tsc --noEmit`                   |
| Build      | tsup (ESM bundle), Docker multi-stage image                                       |
| CI         | GitHub Actions, third-party actions pinned to commit SHAs                         |

## Prerequisites

- Node.js 24 or newer (CI uses the version in `.node-version`)
- pnpm 11 (the exact version is pinned in `packageManager`)
- Docker, for the local PostgreSQL and for building the image

## Quick start

```bash
pnpm install --frozen-lockfile
cp .env.example .env
docker compose up -d db        # PostgreSQL 18; creates the `app` and `app_test` databases
pnpm db:migrate                # apply migrations to `app`
pnpm dev                       # http://127.0.0.1:3000 with pretty logs
```

```bash
curl -s -X POST http://127.0.0.1:3000/api/v1/projects \
  -H 'content-type: application/json' \
  -d '{"name":"Atlas","description":"First project"}'
curl -s 'http://127.0.0.1:3000/api/v1/projects?limit=10'
curl -s http://127.0.0.1:3000/openapi.json
```

## Scripts

| Script                              | What it does                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| `pnpm dev`                          | Watch mode (`tsx`), loads `.env` if present, pretty-prints logs                       |
| `pnpm build`                        | Type-checks `tsconfig.build.json`, then bundles `dist/index.js` and `dist/migrate.js` |
| `pnpm start`                        | Runs the built server                                                                 |
| `pnpm format` / `pnpm format:check` | Prettier write / check                                                                |
| `pnpm lint`                         | ESLint, zero warnings                                                                 |
| `pnpm typecheck`                    | `tsc --noEmit` over source, scripts and tests                                         |
| `pnpm test`                         | Unit and integration tests (needs `TEST_DATABASE_URL`)                                |
| `pnpm test:unit`                    | Unit tests only; no database                                                          |
| `pnpm test:integration`             | Integration tests against PostgreSQL; fails if `TEST_DATABASE_URL` is unset           |
| `pnpm test:coverage`                | Both, with an 81% threshold on lines, branches, functions and statements              |
| `pnpm test:watch`                   | Vitest watch mode                                                                     |
| `pnpm db:generate`                  | Generate a migration from `schema.ts`                                                 |
| `pnpm db:migrate`                   | Apply migrations from source                                                          |
| `pnpm db:migrate:built`             | Apply migrations from `dist` (what the image runs)                                    |
| `pnpm audit:prod`                   | Fails on high or critical advisories in production dependencies                       |
| `pnpm check`                        | Format check, lint, typecheck, coverage and build                                     |

## HTTP API

| Method and path               | Purpose                                                          |
| ----------------------------- | ---------------------------------------------------------------- |
| `GET /health`                 | Liveness: the process is up. Never touches the database          |
| `GET /ready`                  | Readiness: the database answers; `503` otherwise                 |
| `GET /openapi.json`           | OpenAPI 3.1 description (set `OPENAPI_ENABLED=false` to hide it) |
| `POST /api/v1/projects`       | Create; `201`, `400`, `409`                                      |
| `GET /api/v1/projects`        | List newest first; `limit` (1-100) and opaque `cursor`           |
| `GET /api/v1/projects/:id`    | Read; `404` if unknown                                           |
| `PATCH /api/v1/projects/:id`  | Partial update; `404`, `409`                                     |
| `DELETE /api/v1/projects/:id` | Delete; `204`, `404`                                             |

Every error uses one envelope: `{ "error": { "code", "message", "requestId", "details?" } }`.
Send an `x-request-id` header to propagate your own id; it is echoed back and appears in
every log line for the request.

## Configuration

All configuration is environment variables, validated at startup by `src/config/env.ts`;
the process exits with a readable list of problems (never the values) if any is invalid.
`.env.example` documents each variable. `DATABASE_URL` is required everywhere. The
production image reads only real environment variables, not `.env`.

## Project layout

See [`docs/architecture.md`](docs/architecture.md). In short: `src/modules/<name>/` per
business capability, `src/infrastructure/` for the database, `src/bootstrap/` for wiring and
lifecycle, `src/errors/` and `src/observability/` for cross-cutting concerns.

There is no `pnpm-workspace.yaml` package list because this is a single package; the file
exists only to hold pnpm 11 settings. Turning the repository into a monorepo is described
in [`docs/development.md`](docs/development.md).

## Documentation

- [`docs/architecture.md`](docs/architecture.md): modules, boundaries, request lifecycle
- [`docs/development.md`](docs/development.md): day-to-day workflow, migrations, adding a module
- [`docs/testing.md`](docs/testing.md): test strategy, fixtures, coverage
- [`docs/deployment.md`](docs/deployment.md): image, environment, migrations, shutdown, rollback
- [`docs/adr/`](docs/adr/): architecture decision records
- [`AGENTS.md`](AGENTS.md): instructions for AI coding agents

## Troubleshooting

| Symptom                                                 | Cause and fix                                                                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `Invalid configuration: - DATABASE_URL: ...` at startup | A variable is missing or malformed. Compare your environment with `.env.example`                                             |
| `TEST_DATABASE_URL is not set`                          | The integration suite needs PostgreSQL by design. `docker compose up -d db`, then set the variable (it is in `.env.example`) |
| `ERR_PNPM_IGNORED_BUILDS` on install                    | A new dependency has a build script. Review it and record the decision in `allowBuilds` in `pnpm-workspace.yaml`             |
| Port 5432 already in use                                | Another PostgreSQL is running. Change the published port in `docker-compose.yml` and the URLs in `.env`                      |
| `/ready` returns 503                                    | The database is unreachable or the credentials are wrong; `/health` stays 200 on purpose                                     |
| `relation "projects" does not exist`                    | Migrations were not applied to that database: `pnpm db:migrate`                                                              |
