# Development

## Set up

```bash
pnpm install --frozen-lockfile
cp .env.example .env
docker compose up -d db
pnpm db:migrate
pnpm dev
```

`docker compose up -d db` starts PostgreSQL 18 with two databases: `app` for development and
`app_test` for the integration suite (created by `docker/initdb/`). The init script only runs
when the data volume is first created; after changing it, run `docker compose down -v` to
recreate the volume (this deletes local data).

`.env` is read by `pnpm dev`, `pnpm db:migrate` and Vitest. It is never read by the
production build, which uses real environment variables.

## Daily loop

```bash
pnpm dev                 # edit, save, the server restarts
pnpm test:unit           # fast, no database
pnpm test:integration    # needs the database
pnpm check               # before pushing: format, lint, types, coverage, build
```

`pnpm format` rewrites files; `pnpm format:check` only reports. Lint is type-aware, so the
first run after a dependency change is slow.

## Changing the schema

1. Edit `src/infrastructure/database/schema.ts`.
2. `pnpm db:generate`. drizzle-kit writes a SQL file and updates `migrations/meta/`. Read the
   SQL: confirm it does what you meant and that nothing destructive slipped in.
3. `pnpm db:migrate` and run `pnpm test:integration`.
4. Commit the schema change, the SQL and the `meta/` files together.

Rules: never edit a migration that has been applied anywhere; add a new one. Adding a NOT
NULL column to a populated table needs a default or a backfill. Renames and drops go in two
deploys (add and switch reads, then remove) so the previous release keeps working during a
rolling deployment.

## Adding a module

1. Copy `src/modules/projects/` to `src/modules/<name>/` and rename. Keep the file roles.
2. Add the table to `schema.ts` and generate a migration.
3. Register the routes in `src/app.ts` and construct the service in
   `src/bootstrap/dependencies.ts`.
4. Add unit tests (in-memory repository, `app.inject`) and integration tests (real database).
5. If the module adds configuration, add it to `EnvSchema`, `.env.example` and the README.

## Environment variables

Defined and documented in `src/config/env.ts` and `.env.example`. Add a variable in both
places in the same change; the unit tests for `loadEnv` show the pattern.

## Debugging

- `LOG_LEVEL=debug pnpm dev` shows request and readiness detail.
- Every response carries `x-request-id`; search the logs for it.
- To see the SQL a migration would run without applying it, read the generated file in
  `migrations/`.
- Source maps are on for `pnpm start`, so stack traces point at TypeScript.

## Turning this into a monorepo

`pnpm-workspace.yaml` currently only holds pnpm settings. To add packages, add
`packages: ["apps/*", "packages/*"]` there, move this service to `apps/api`, move shared
schemas and configuration into `packages/*` with explicit `exports`, and keep the
direction of dependencies one-way (apps depend on packages, never the reverse). Do not
import another package's internal source files by path.

## Dependencies

```bash
pnpm outdated            # what is behind
pnpm audit:prod          # fails on high/critical advisories in production dependencies
pnpm why <package>       # who pulls a package in
```

Review major upgrades and read changelogs. pnpm 11 stops an install while a dependency has
an unreviewed build script, until a decision is recorded in `allowBuilds`
(`pnpm-workspace.yaml`); that is intended, so read the script before approving it.
