# Architecture

## Shape

One deployable service. Code is organised by business capability (`src/modules/<name>`),
with the technical concerns every capability shares kept apart from it:

```text
src/
  index.ts                  process entry (glue only)
  app.ts                    buildApp(): Fastify instance from explicit dependencies
  config/env.ts             Zod-validated configuration, the only reader of process.env
  bootstrap/                composition root, application lifecycle, shutdown handlers
  errors/                   AppError hierarchy, envelope schema, Fastify error handler
  infrastructure/database/  Drizzle schema, pooled client, migration runner, driver errors
  modules/
    health/                 /health and /ready
    projects/               the worked example: types, schemas, errors, repository,
                            service, handlers, routes, index
  observability/            pino factory and redaction list
  shared/                   Logger interface, pagination helpers
```

## Layers inside a module

```mermaid
flowchart LR
  HTTP[HTTP request] --> R[routes.ts<br/>Fastify + Zod schemas]
  R --> H[handlers.ts<br/>HTTP shape <-> domain]
  H --> S[service.ts<br/>business rules]
  S --> P[(ProjectRepository port)]
  P --> D[repository.ts<br/>Drizzle implementation]
  D --> DB[(PostgreSQL)]
```

| File            | Responsibility                                                                             | May import                            |
| --------------- | ------------------------------------------------------------------------------------------ | ------------------------------------- |
| `types.ts`      | Domain types (`Project`, `ProjectId`, cursors)                                             | nothing                               |
| `schemas.ts`    | Zod contracts for requests and responses                                                   | `zod`, `shared/pagination`            |
| `errors.ts`     | Domain errors (`ProjectNotFoundError`)                                                     | `errors/app-error`                    |
| `service.ts`    | Business rules; depends on the repository port and a `Logger`                              | module types and errors, `shared`     |
| `handlers.ts`   | Validated input to domain calls and back to response DTOs; cursor codec                    | service, schemas, `shared/pagination` |
| `routes.ts`     | Status codes, schemas, OpenAPI metadata                                                    | handlers, schemas, `errors/schemas`   |
| `repository.ts` | The port interface and the Drizzle implementation; maps unique violations to domain errors | `infrastructure/database`             |
| `index.ts`      | The module's public surface                                                                | the files above                       |

`tests/unit/architecture.test.ts` fails the build if business files import Fastify, Drizzle,
postgres.js, pino or `infrastructure/`, if anything other than repositories and the
composition root imports the database layer, or if imports form a cycle.

## Request lifecycle

1. Fastify assigns a request id (a safe incoming `x-request-id`, otherwise a UUID) and
   sets it on the response.
2. `@fastify/helmet` adds security headers.
3. The route's Zod schemas validate params, query and body. A failure is a `400` with
   per-field `details`; the handler never runs.
4. The handler maps the validated input to a domain call; the service applies rules and
   calls the repository; Drizzle runs parameterised SQL.
5. The result is mapped to a response DTO and serialised through the route's response
   schema, so an internal field cannot leak by accident.
6. Any thrown error reaches `errors/error-handler.ts`: an `AppError` keeps its status and
   code, validation errors become `400`, Fastify client errors keep their `4xx`, and
   everything else is a generic `500`. 5xx errors are logged with the full error; the
   response never contains a stack or driver message.

## Composition and lifecycle

`bootstrap/dependencies.ts` is the only place that knows which implementation backs an
interface. `bootstrap/application.ts` builds the app, starts it, and closes the pool in an
`onClose` hook, after Fastify has drained requests. `bootstrap/shutdown.ts` turns SIGTERM and
SIGINT into one graceful stop with a hard timeout (`SHUTDOWN_TIMEOUT_MS`); unhandled
rejections and uncaught exceptions drain the same way but exit non-zero.

## Data

PostgreSQL is the system of record. `src/infrastructure/database/schema.ts` defines tables,
including constraints that the database enforces regardless of which writer is used (unique
name, non-blank, length limit). Timestamps are `timestamp(3) with time zone` so a JavaScript
`Date` round-trips exactly, which keyset pagination relies on. Lists paginate with an opaque
cursor over `(created_at, id)` descending; it is parsed and validated on every request
because a client controls it.

## Cross-cutting decisions

- **Errors:** one envelope, stable `code` strings, `requestId` in every error body.
- **Logging:** pino JSON lines, request-scoped child loggers, redaction of credentials.
- **Configuration:** validated once at startup; no defaults for secrets or the database URL.
- **Security headers:** `@fastify/helmet` defaults. Authentication, CORS and rate limiting
  are deliberately absent (see below).

## Extending

| You need                        | Add                                                                                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A new resource                  | A directory under `src/modules/` shaped like `projects`, a table in `schema.ts`, a migration, routes registered in `app.ts`, wiring in `bootstrap/dependencies.ts`                        |
| Authentication or authorisation | A Fastify plugin registered in `buildApp` that sets `request.user`, authorisation checks in the service layer (not routes), and tests for no token, expired token and cross-tenant access |
| Rate limiting                   | `@fastify/rate-limit` in `buildApp`, backed by a shared store (Redis) if more than one instance runs                                                                                      |
| Background work                 | A separate entry point that reuses `compose()`, with a persistent queue for jobs that must survive a restart                                                                              |
| Metrics and tracing             | OpenTelemetry instrumentation loaded before the app (`--import`), and a metrics endpoint kept off the public listener                                                                     |
| Multi-tenancy                   | A tenant id on every table, derived from the authenticated principal, never from the request body                                                                                         |
