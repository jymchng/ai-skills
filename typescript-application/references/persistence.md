# Persistence

PostgreSQL as the default store, a type-safe query layer chosen on purpose, and schema, migration, transaction and query rules that keep data correct under concurrency.

Enforce invariants in the database as well as in application code. Application checks can be raced, bypassed by a second writer or skipped by a script; a constraint cannot.

## Choosing the data-access library

Versions below were read from the npm registry on 2026-11-29. Behavioural claims describe each tool's documented model; read the docs for the version you install.

| Tool | Seen | Model | Choose it when | Watch out for |
| --- | --- | --- | --- | --- |
| Drizzle ORM | 0.45.4 (`drizzle-kit` 0.31.11) | Schema in TypeScript, SQL-shaped query builder, migrations generated as plain SQL files | You want SQL control with inferred types and reviewable migrations. Default for this skill's backend template | Pre-1.0: pin the version and read release notes on upgrade; it wraps driver errors, so inspect `error.cause` |
| Kysely | 0.29.9 (engines Node >=22) | Type-safe query builder over a schema interface you maintain or generate | Complex hand-written SQL where you want builder safety without an ORM; schema owned elsewhere | You supply migrations and the schema types |
| Prisma | client 7.10.1 at check time | Schema-first (`schema.prisma`), generated client, own migration engine | Team values the schema DSL, generated client and tooling over SQL proximity | A generation step and its own runtime/engine behaviour to understand in your deploy target |
| `pg` / `postgres` | 8.23.1 / 4.1.1 | Raw drivers | A few queries, scripts, or as the driver underneath a builder | You hand-write types and mapping |
| TypeORM | n/a | Decorator entities | An existing TypeORM codebase | Not a default for new work |

Rules: one data-access library per repository; never mix two ORMs. Prefer Drizzle or Kysely when explicit SQL and inference matter; choose Prisma when its workflow earns its weight. The driver choice is separate: `postgres` (postgres.js) uses prepared statements by default, which matters behind transaction-mode poolers; `pg` has the widest ecosystem support. Both are Node drivers; on Workers or other edge runtimes verify driver and connection strategy first (see `deploy-cloudflare-workers.md`).

## Schema design

| Concern | Rule | Why |
| --- | --- | --- |
| Primary keys | `uuid` with a database default. PostgreSQL 18 added a built-in `uuidv7()` (time-ordered; released 2025-09-25) which keeps indexes denser than random v4; `gen_random_uuid()` works on older versions | Non-guessable, mergeable ids; time-ordered ids improve index locality |
| Foreign keys | Declare them, with an explicit `ON DELETE` rule | Orphans are data corruption |
| Uniqueness | Unique constraints for natural keys, per-tenant (`UNIQUE (organisation_id, slug)`) | The only race-free uniqueness check |
| Checks | `CHECK` constraints for ranges and enums-as-text | Invalid states unrepresentable even for a direct SQL writer |
| Nullability | `NOT NULL` unless "unknown" is a real state | `null` spreads defensive code everywhere |
| Time | `timestamptz`, stored in UTC; `created_at` and `updated_at` | Local times in a database become bugs twice a year |
| Money | Integer minor units plus a currency code; `numeric` only when you truly need fractions | Floating point loses cents |
| JSON | `jsonb` for genuinely extensible attributes; parse with a schema on read | Business rules in unvalidated JSON are invisible to the database |
| Soft delete | `deleted_at timestamptz` only when history must survive; add a partial index `WHERE deleted_at IS NULL` | Every query now has to remember the filter; decide once |
| Tenancy | A `tenant`/`organisation` column on every tenant-owned table, leading in each index | Isolation is a column, enforced by repository signatures |
| Denormalise last | Normalise first; copy data only for measured read cost | Duplicates drift |

```ts
import { and, desc, eq, lt, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import type { CursorPosition } from "./pagination.js";

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id").notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("projects_org_slug_idx").on(table.organisationId, table.slug),
    // Tenant first, then the exact sort order the list query uses.
    index("projects_org_created_idx").on(table.organisationId, table.createdAt.desc(), table.id.desc()),
  ],
);

export type Db = PostgresJsDatabase;

// Keyset pagination: the tenant filter is a required argument, not an optional extra.
export async function listProjects(
  db: Db,
  input: { readonly organisationId: string; readonly limit: number; readonly after: CursorPosition | null },
) {
  const { after } = input;
  return db
    .select({
      id: projects.id,
      slug: projects.slug,
      name: projects.name,
      createdAt: projects.createdAt,
    })
    .from(projects)
    .where(
      and(
        eq(projects.organisationId, input.organisationId),
        after === null
          ? undefined
          : or(
              lt(projects.createdAt, after.createdAt),
              and(eq(projects.createdAt, after.createdAt), lt(projects.id, after.id)),
            ),
      ),
    )
    .orderBy(desc(projects.createdAt), desc(projects.id))
    .limit(input.limit + 1);
}
```

This and the transaction helper below compile under the strict set with `drizzle-orm` 0.45.4 and `postgres` 4.1.1 (checked 2026-11-29). They were not run against a database in this document; the backend template's integration tests do that. `CursorPosition` is defined in `backend-api.md`. Every value reaches the database as a bound parameter through the builder; never build SQL by concatenating request data. When you need raw SQL, use the library's tagged template so interpolations stay parameters.

## Migrations

| Rule | Detail |
| --- | --- |
| Every schema change is a migration, committed | The database in each environment is reproducible from the repository |
| Generate, then read the SQL | The generator proposes; a human reviews destructive statements |
| Never edit an applied migration | Add a new one; editing forks history between environments |
| Destructive changes are staged (expand, migrate, contract) | Add the new column, backfill, switch reads and writes, drop the old column in a later release so a rollback stays possible |
| `NOT NULL` on an existing table needs a default or a backfill in the same migration | Otherwise the migration fails on real data |
| Large-table changes need care | Add indexes with `CREATE INDEX CONCURRENTLY` (outside a transaction); avoid table rewrites during peak traffic |
| Test migrations | Apply all of them to an empty database in CI, then run integration tests against it; also test upgrading from the previous release's schema when you have real data |
| CI drift check | Fail the build when the schema code and the migration history disagree (generate and assert no new file) |
| Run migrations as a release step before traffic shifts | Keep each migration compatible with the code of the previous release |

## Transactions and concurrency

| Rule | Why |
| --- | --- |
| Wrap multi-statement invariants in one transaction; a single statement does not need one | Atomicity where it matters, no cost where it does not |
| No network call to another service inside a transaction | It holds a connection and locks for the duration of someone else's latency |
| Convert unique violations (`23505`) to a domain conflict (`409`), not a 500 | The constraint is the authoritative duplicate check |
| Retry serialization failures (`40001`) and deadlocks (`40P01`) with jittered backoff | They are expected under contention and safe to retry when the transaction has no external side effects |
| Use `SELECT ... FOR UPDATE` (and `SKIP LOCKED` for work queues) when two writers must not both act | Optimistic checks alone race |
| Optimistic concurrency for user edits | `WHERE id = $1 AND version = $2` and check the affected row count |
| Set `statement_timeout` and `idle_in_transaction_session_timeout` for the application role | A runaway query or forgotten transaction cannot pin the pool |

```ts
// Same module as the schema above (it reuses `Db`).
import { setTimeout as sleep } from "node:timers/promises";

// Drizzle wraps driver errors in its own error; the SQLSTATE lives on the cause chain.
export function pgErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = current.cause;
  }
  return undefined;
}

export const UNIQUE_VIOLATION = "23505";
const RETRYABLE = new Set(["40001", "40P01"]); // serialization_failure, deadlock_detected

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function withTransactionRetry<T>(
  db: Db,
  work: (tx: Tx) => Promise<T>,
  attempts = 3,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.transaction(work);
    } catch (error) {
      const code = pgErrorCode(error);
      if (attempt >= attempts || code === undefined || !RETRYABLE.has(code)) throw error;
      await sleep(Math.random() * 50 * 2 ** attempt); // jittered backoff
    }
  }
}
```

The cause-chain walk is not hypothetical: with `drizzle-orm` 0.45.4 a failed query surfaced as "Failed query: ..." with the driver's `PostgresError` as the cause in this session, so reading `.code` off the top-level error finds nothing. The chain walk and the transaction helper's retry decision were exercised against synthetic errors; the retry path against a real contended database was not.

## Query performance

| Problem | Remedy |
| --- | --- |
| N+1 (a query per row) | Join, or fetch related rows with one `WHERE id = ANY(...)` and group in memory |
| Unbounded results | Always `LIMIT`; paginate (keyset for large sets) |
| Over-fetching | Select the columns the response needs; the DTO is the source |
| Missing index | Add indexes from measured query patterns, not guesses. Inspect with `EXPLAIN (ANALYZE, BUFFERS)` on realistic data volumes |
| Index that does not match the query | Leading column is the equality filter (tenant), then the sort columns in the same direction as the `ORDER BY` |
| Sequential scan on a soft-delete table | Partial index `WHERE deleted_at IS NULL` |
| Slow `COUNT(*)` for "total results" | Offer it only when needed, or use an estimate; see `backend-api.md` |
| Connection exhaustion | One pool per process; size pools so `replicas x pool size` stays under `max_connections`; put a pooler (such as PgBouncer) in front for many short-lived instances, and check its transaction-mode behaviour against prepared statements for your driver |
| Slow queries nobody noticed | Enable `pg_stat_statements`; set a slow-query log threshold; export query timing in traces |

An ORM-generated query is not automatically efficient. Log the SQL for the endpoints that matter and read it.

## Tenant isolation in the data layer

| Layer | Mechanism |
| --- | --- |
| Types | Repository functions require the tenant id as an argument; there is no overload without it |
| Queries | Every tenant-owned query filters on it; a lookup by `id` alone is a defect |
| Database (optional, for high-risk data) | Row-level security with the tenant set per transaction (`SET LOCAL`); it backstops a forgotten filter, it does not replace the filter |
| API | The tenant comes from the verified session, never from a path, query or body value |

Return "not found" for another tenant's row, not "forbidden". Add a cross-tenant test for every repository function; see `security.md`.

## Alternatives and trade-offs

| Decision | Option A | Option B | Rule |
| --- | --- | --- | --- |
| ORM vs builder | Drizzle (types from schema code) | Kysely (types from a schema interface) | Drizzle when you also want generated migrations; Kysely when the schema is managed elsewhere |
| Migrations | Generated SQL, committed (Drizzle, Prisma Migrate) | Hand-written SQL runner (`node-pg-migrate`, Flyway, Atlas) | Generated for velocity; hand-written when a DBA owns schema or changes are complex |
| IDs | UUID (v7 where available) | `bigint` identity | UUID for public, mergeable ids; `bigint` for internal high-volume tables where size matters |
| Multi-tenancy | Shared tables with a tenant column | Schema- or database-per-tenant | Shared by default; separate only for hard isolation or per-tenant restore requirements |
| Edge runtime | HTTP/serverless-friendly driver or a connection-pooling proxy | Direct TCP driver | Verify per platform; do not assume Node drivers work |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `too many clients already` | A pool per request, or replicas x pool size exceeds the server limit | Create one pool per process; add a pooler; lower pool size |
| Unique violation surfaces as HTTP 500 | The driver error is wrapped and the code is on `cause` | Read the SQLSTATE through the cause chain and map `23505` to `409` |
| Migration passes locally, fails in CI | Local database had hand-applied changes | Build the CI database from migrations only; recreate local with the same command |
| Deadlock errors under load | Transactions lock rows in different orders | Lock in a consistent order; retry `40P01`; keep transactions short |
| List endpoint slow only for big tenants | Index does not lead with the tenant or does not match the sort | Rebuild the composite index; confirm with `EXPLAIN` |
| Another tenant's data in a response | A query filtered by `id` only | Make the tenant argument mandatory; add the regression test |
| Query timeouts in production only | Missing index at production volume | Reproduce with realistic data; add the index concurrently |
| Prepared-statement errors behind a pooler | Pooler in transaction mode and a driver using named statements | Disable prepared statements for that driver or use a session-mode pooler |

## Related references

- `typescript-standards.md` — typed rows, DTOs and JSON-column parsing.
- `backend-api.md` — pagination, idempotency and conflict mapping on top of these queries.
- `security.md` — tenant isolation and authorization checks that wrap data access.
- `async-concurrency.md` — locking, outbox and queue patterns that use the database.
- `testing.md` — integration tests against real PostgreSQL and migration tests.
- `architecture.md` — the infrastructure layer that owns this code.
