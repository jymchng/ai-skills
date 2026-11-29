# ADR 0001: Technology stack

- Status: accepted
- Date: 2026-11-29

## Context

The service needs a typed HTTP API over PostgreSQL that is cheap to operate, hard to misuse,
and understandable to a new engineer or an AI coding agent without a long onboarding. It is a
single deployable service, run as a container, with a small dependency tree. The choices below
were made against the project's requirements, not for popularity, and each has a stated
reason to revisit.

## Decision

| Concern         | Choice                                                   | Alternatives considered | Why this one                                                                                                                                                                                                                |
| --------------- | -------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime         | Node.js LTS, ESM                                         | Bun, Deno               | Broadest hosting and library compatibility; the stack's native pieces (postgres.js, pino, Fastify) are Node-first. Revisit if a platform requires another runtime                                                           |
| HTTP framework  | Fastify 5                                                | Hono, NestJS, Express   | Schema-first request and response handling, a mature plugin system and good throughput without a framework-sized dependency tree. Hono would be chosen for edge runtimes; NestJS only if its module and DI system is wanted |
| Validation      | Zod 4, via `fastify-type-provider-zod`                   | Valibot, TypeBox        | One schema yields the runtime check, the TypeScript type and the OpenAPI document                                                                                                                                           |
| Database        | PostgreSQL                                               | MySQL, SQLite           | Strong constraints and transactional guarantees; ubiquitous managed offerings                                                                                                                                               |
| Data access     | Drizzle ORM + postgres.js, SQL migrations by drizzle-kit | Prisma, Kysely, TypeORM | SQL-shaped, typed from the schema file, and migrations are plain reviewable SQL. Kysely is an equally good fit; Prisma if its client workflow is preferred                                                                  |
| Logging         | pino                                                     | winston                 | Structured JSON, low overhead, built-in redaction; Fastify uses it natively                                                                                                                                                 |
| Tests           | Vitest + V8 coverage                                     | Jest                    | TypeScript and ESM work without transpiler configuration                                                                                                                                                                    |
| Package manager | pnpm                                                     | npm, Yarn               | Strict dependency resolution (undeclared imports fail), reproducible lockfile, fast installs                                                                                                                                |
| Build           | tsup (esbuild)                                           | tsc emit, tsdown        | A two-entry ESM bundle with dependencies left external; type-checking stays with `tsc --noEmit`                                                                                                                             |
| Lint and format | ESLint (type-aware) + Prettier                           | Biome                   | Type-aware rules (floating promises, unsafe `any`) are not available elsewhere yet. Revisit Biome as its type-aware coverage grows                                                                                          |
| TypeScript      | 6.0.x                                                    | 7.x                     | typescript-eslint's supported range stops below 6.1 at the time of writing. Revisit when it supports TypeScript 7                                                                                                           |

## Consequences

- Business rules depend on small interfaces (`ProjectRepository`, `Logger`), so replacing
  Drizzle or pino touches one layer, not the whole code base.
- The unit suite runs without infrastructure; the integration suite requires PostgreSQL and
  fails if it is missing.
- Dependency upgrades that cross the ranges above (TypeScript 7, ESLint plugins, pnpm major
  versions) need deliberate review; Dependabot proposes them, it does not merge them.
- Authentication, rate limiting, metrics and background jobs are not included. They are
  added when a requirement exists, as Fastify plugins or separate entry points, following
  `docs/architecture.md`.

## References

- Fastify, Drizzle ORM, postgres.js, Zod, Vitest, pino and pnpm documentation for the
  versions pinned in `package.json`.
- Node.js release schedule (the LTS line in `.node-version`).
