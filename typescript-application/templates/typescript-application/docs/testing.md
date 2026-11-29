# Testing

Coverage is an indicator, not the goal: the thresholds (81% on lines, branches, functions
and statements, enforced by `vitest.config.ts`) exist to catch a module nobody tested, and
they are never met by adding assertions that check nothing.

## Two suites

|             | `tests/unit`                            | `tests/integration`                                               |
| ----------- | --------------------------------------- | ----------------------------------------------------------------- |
| Command     | `pnpm test:unit`                        | `pnpm test:integration`                                           |
| Needs       | nothing                                 | PostgreSQL via `TEST_DATABASE_URL`                                |
| Persistence | in-memory repository (`tests/fixtures`) | the real Drizzle repository and migrations                        |
| HTTP        | `app.inject` over fakes                 | `app.inject` over the real composition, plus one real socket test |
| Files       | run in parallel                         | run serially; each test truncates `projects`                      |

`pnpm test` and `pnpm test:coverage` run both. The integration project has a global setup
that applies the migrations and **throws if `TEST_DATABASE_URL` is unset**, so a pipeline
that loses its database fails instead of reporting a green run that tested nothing.

```bash
docker compose up -d db
TEST_DATABASE_URL=postgres://app:app@127.0.0.1:5432/app_test pnpm test:coverage
```

(or put the variable in `.env`; `vitest.config.ts` loads it.) Point it at a disposable
database: the suite deletes rows.

## What is covered where

| Area                                                             | Tests                                                                |
| ---------------------------------------------------------------- | -------------------------------------------------------------------- |
| Configuration parsing, defaults, errors never echoing values     | `unit/config/env.test.ts`                                            |
| Error model and the envelope, no leaked internals                | `unit/errors`, `unit/app.test.ts`                                    |
| Business rules, ordering, pagination, ties                       | `unit/projects/service.test.ts`                                      |
| Routes, validation, status codes, OpenAPI, request ids, headers  | `unit/projects/routes.test.ts`, `unit/app.test.ts`                   |
| Cursor handling and forged cursors                               | `unit/shared/pagination.test.ts`, `integration/projects-api.test.ts` |
| Graceful shutdown, signal handling, timeout                      | `unit/bootstrap/shutdown.test.ts`, `integration/lifecycle.test.ts`   |
| Log redaction                                                    | `unit/observability/logger.test.ts`                                  |
| Module boundaries and import cycles                              | `unit/architecture.test.ts`                                          |
| SQL behaviour, constraints, keyset pagination on tied timestamps | `integration/projects-repository.test.ts`                            |
| Migrations, idempotence, the migrate CLI                         | `integration/migrations.test.ts`                                     |
| Readiness with the database down                                 | `integration/lifecycle.test.ts`                                      |

## Writing tests

- Test behaviour through the public surface (`app.inject`, service methods), including the
  failure path: not found, conflict, invalid input, dependency down.
- Control time with the injected `now` instead of sleeping or mocking global timers, except
  where the timer is the thing under test (`shutdown.test.ts` uses fake timers).
- Build data with `tests/factories`; do not copy literal objects between tests.
- Keep the in-memory repository honest: when the SQL behaviour changes, change the fake and
  the integration test together.
- A test that needs to be skipped when something is missing is a defect. Integration tests
  never skip.

## Adding security tests

When authentication or tenancy is added (see `docs/architecture.md`), add tests for: no
credentials, invalid and expired credentials, insufficient permission, access to another
tenant's data, oversized bodies, and over-limit requests. The existing validation and error
tests show the shape.

## Coverage

`pnpm test:coverage` prints a table and writes `coverage/` (HTML and LCOV). `src/index.ts`
is the only excluded file: it binds the real process, and everything it calls is tested.
Do not add real logic to the exclusions.
