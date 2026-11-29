# Backend API Design

REST conventions, a single error model, OpenAPI as a by-product of the route schemas, and the pagination and idempotency patterns that survive production traffic.

The route schema is the contract: it validates input, types the handler, documents the endpoint and shapes the response. Maintain it once. A hand-written OpenAPI file next to the code is a second source of truth that drifts.

## Resource conventions

```text
GET    /api/v1/projects            list (paginated, filterable)
POST   /api/v1/projects            create
GET    /api/v1/projects/:id        read
PATCH  /api/v1/projects/:id        partial update
PUT    /api/v1/projects/:id        full replace (only if clients genuinely replace)
DELETE /api/v1/projects/:id        delete
POST   /api/v1/projects/:id/archive   a state transition that is not a field edit
```

| Rule | Detail |
| --- | --- |
| Nouns, plural, lowercase | Verbs only for actions that are not CRUD (`/archive`, `/cancel`), always `POST` |
| Methods mean what HTTP says | `GET` is safe and cacheable; `PUT` and `DELETE` are idempotent; `POST` is neither unless you make it so |
| Status codes carry the outcome | See the table below; never `200` with an error body |
| Version in the path (`/v1`) | A breaking change gets `/v2`; additive changes stay in place |
| One response shape per resource | The same DTO (see `typescript-standards.md`) from list, read and write endpoints |
| Tenant from the session, never the path or body | See `security.md` |

| Situation | Status |
| --- | --- |
| Created a resource | `201` with a `Location` header |
| Accepted for asynchronous processing | `202` with a status resource |
| Success with no body | `204` |
| Malformed JSON, wrong content type | `400` |
| Syntactically valid but failed validation | `422` (pick `400` or `422` once and keep it) |
| Not authenticated / token invalid | `401` |
| Authenticated but not permitted | `403`; use `404` when revealing existence would leak data |
| Missing resource | `404` |
| State conflict, duplicate, stale update | `409` (or `412` with `If-Match`) |
| Payload too large | `413` |
| Rate limited | `429` with `Retry-After` |
| Upstream dependency failed | `502`/`503`/`504` |
| Anything unexpected | `500` with no internals |

## Error model

One shape, produced in one place. RFC 9457 (July 2023, obsoletes RFC 7807; checked 2026-11-29) defines the media type `application/problem+json` with `type`, `title`, `status`, `detail` and `instance`; extend it with a stable machine-readable `code` and optional field errors.

```ts
import Fastify from "fastify";
import type { FastifyError } from "fastify";

export type ErrorCode =
  | "validation_failed"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "upstream_failed"
  | "internal";

const STATUS: Readonly<Record<ErrorCode, number>> = {
  validation_failed: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  upstream_failed: 502,
  internal: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fieldErrors: Readonly<Record<string, readonly string[]>> | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    options?: { cause?: unknown; fieldErrors?: Record<string, readonly string[]> },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.fieldErrors = options?.fieldErrors;
  }

  get status(): number {
    return STATUS[this.code];
  }
}

// RFC 9457 problem details, plus a stable machine-readable `code`.
export interface ProblemDetails {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly code: ErrorCode;
  readonly detail: string;
  readonly instance: string;
  readonly errors?: Readonly<Record<string, readonly string[]>>;
}

function isFastifyValidation(error: Error): error is FastifyError {
  return "validation" in error && (error as FastifyError).validation !== undefined;
}

export function toProblem(error: Error, requestId: string): ProblemDetails {
  const base = { instance: `urn:request:${requestId}` } as const;
  if (error instanceof AppError) {
    return {
      ...base,
      type: `https://errors.example.com/${error.code}`,
      title: error.code,
      status: error.status,
      code: error.code,
      detail: error.message,
      ...(error.fieldErrors === undefined ? {} : { errors: error.fieldErrors }),
    };
  }
  if (isFastifyValidation(error)) {
    return {
      ...base,
      type: "https://errors.example.com/validation_failed",
      title: "validation_failed",
      status: 422,
      code: "validation_failed",
      detail: "The request did not match the expected shape.",
    };
  }
  // Anything else is a bug or an infrastructure fault: say nothing about why.
  return {
    ...base,
    type: "https://errors.example.com/internal",
    title: "internal",
    status: 500,
    code: "internal",
    detail: "An unexpected error occurred.",
  };
}

export const app = Fastify({ bodyLimit: 1_048_576, requestTimeout: 30_000 });

app.setErrorHandler((error: Error, request, reply) => {
  const problem = toProblem(error, request.id);
  if (problem.status >= 500) request.log.error({ err: error }, "request failed");
  return reply.status(problem.status).type("application/problem+json").send(problem);
});

app.setNotFoundHandler((request, reply) =>
  reply
    .status(404)
    .type("application/problem+json")
    .send(toProblem(new AppError("not_found", "Route not found."), request.id)),
);
```

That code type-checks under the strict set with Fastify 5.12.8 and a unit check confirmed that an unknown `Error` never reaches the response body (checked 2026-11-29). Replace the `errors.example.com` URIs with your own error-documentation URLs.

| Rule | Why |
| --- | --- |
| Internals never reach the client | Stack traces, SQL text and library messages disclose structure and credentials; keep them in logs keyed by the request id |
| `code` is a contract | Clients branch on `code`, not on `detail` wording |
| Log 5xx at error level with the cause; 4xx at info or not at all | A flood of expected 4xx is noise that hides real failures |
| Handlers throw `AppError` (or return a Result); one mapper builds the response | Status codes scattered across handlers become inconsistent |
| Register a not-found handler | Otherwise the framework's default 404 body bypasses your error shape |
| Never swallow a rejected promise inside a handler | An unawaited failure reports success to the client |

## OpenAPI

| Stack | Mechanism |
| --- | --- |
| Fastify | Zod schemas on routes through `fastify-type-provider-zod` (7.0.0, pairs with Zod 4 from 5.x per its README) with `@fastify/swagger` 9.9.x and `@fastify/swagger-ui` 6.1.x; `fastify-zod-openapi` 5.7.x is an alternative |
| Hono | `@hono/zod-openapi` 1.6.x defines the route and the OpenAPI entry together |
| Anything else with Zod | `@asteasolutions/zod-to-openapi` 9.1.x registers schemas explicitly |
| Schema-first teams | Author the OpenAPI document, generate types with `openapi-typescript` 7.13.x and a client with `openapi-fetch` 0.17.x |

(All names and versions checked on the npm registry 2026-11-29; API details come from each package's documentation, so read the version you install.)

Requirements: document request and response schemas, authentication, every error response (reference the problem schema), pagination parameters, rate-limit behaviour and deprecations. Serve the document and UI only where intended (disable the UI in production if the API is not public). Generate the document in CI and fail if it differs from the committed copy when you publish it as an artefact; a published spec that does not match behaviour is worse than none.

## Pagination

| Choose | When | Cost |
| --- | --- | --- |
| Cursor (keyset) | Large or fast-changing sets, infinite scroll, anything exposed to untrusted clients | No random page access; needs a deterministic total order |
| Offset/limit | Small, stable sets that need "page 7 of 12" | `OFFSET` scans skipped rows; rows shift between requests so items repeat or vanish |

Rules for both: a server-enforced maximum `limit`, a deterministic sort with a unique tie-breaker (`created_at` then `id`), documented semantics, and validation of every parameter, including the cursor, which is client-supplied input.

```ts
import { z } from "zod";

export const PageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(512).optional(),
});

export interface CursorPosition {
  readonly createdAt: Date;
  readonly id: string;
}

const CursorPayloadSchema = z.object({ c: z.iso.datetime(), i: z.uuid() });

export function encodeCursor(position: CursorPosition): string {
  const payload = { c: position.createdAt.toISOString(), i: position.id };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

// A cursor comes from the client, so it is untrusted input like any other.
export function decodeCursor(raw: string): CursorPosition | null {
  try {
    const json: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    const parsed = CursorPayloadSchema.safeParse(json);
    if (!parsed.success) return null;
    return { createdAt: new Date(parsed.data.c), id: parsed.data.i };
  } catch {
    return null;
  }
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

// Fetch `limit + 1` rows; the extra row proves there is a next page without a COUNT(*).
export function toPage<T extends CursorPosition>(rows: readonly T[], limit: number): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const hasMore = rows.length > limit && last !== undefined;
  return { items, nextCursor: hasMore ? encodeCursor(last) : null };
}
```

Round trip, tampered cursor and boundary cases were executed against the compiled sample (2026-11-29). A bad cursor returns `422`, not a `500` and not an unbounded scan. If the cursor encodes filters or must not be forged, sign it with an HMAC. The matching keyset query is in `persistence.md`; offering a total count costs a `COUNT(*)`, so add it only when the UI needs it.

## Idempotency

Retries are normal: clients time out, proxies retry, webhooks are redelivered. Make operations with external side effects safe to repeat.

| Operation | Mechanism |
| --- | --- |
| `PUT`, `DELETE` | Idempotent by definition; implement them that way |
| `POST` that creates or charges | Client sends an `Idempotency-Key` header (an IETF HTTP API working-group draft as far as this document's author knows; its current status was not re-checked, but the header is a widespread convention); server stores `(scope, key) -> request fingerprint + response` and replays the stored response |
| Inbound webhooks | Deduplicate on the provider's event id in a table with a unique constraint |
| Queue consumers | Same: a unique key per logical operation; see `async-concurrency.md` |

Implementation points: scope keys per authenticated principal (a key from one tenant must not collide with another's); store a hash of the request body and reject a reused key with a different body (`422` or `409`); handle concurrent duplicates with a unique constraint plus an "in progress" state, not a read-then-write race; expire keys after a fixed window; return the original status and body on replay. Never treat "we have not seen this key" as proof of "this has not happened" if the first attempt's outcome is unknown; reconcile with the provider.

## Other conventions

| Topic | Rule |
| --- | --- |
| Request limits | Set `bodyLimit`, header limits and a request timeout in the framework config; a missing limit is a denial-of-service switch |
| Content types | Accept `application/json` only unless an endpoint needs more; reject others with `415` |
| Webhooks received | Read the raw body, verify the signature (constant-time), then parse; answer `2xx` quickly and do heavy work asynchronously |
| Deprecation | Announce with a `Sunset` header (RFC 8594) and documentation before removal; keep the old version running through the notice period |
| CORS | Allowlist exact origins; never reflect `Origin`; see `security.md` |
| Caching | Set `Cache-Control` deliberately; authenticated responses are `private` or `no-store` |
| Compression, ETags | Add when measured; do not buffer large bodies to compute them |
| Health | `/health` (process is up; no dependencies) and `/ready` (dependencies reachable); keep both unauthenticated and free of internal detail |

## Alternatives and trade-offs

| Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| REST + OpenAPI (this document) | Cacheable, tool-rich, universally understood | Over/under-fetching; many round trips for complex views | Default for public and internal APIs |
| GraphQL | Clients choose fields; one endpoint | Query-cost control, caching, N+1 and authorization at field level are your problem | Many heterogeneous clients with differing data needs |
| tRPC (or shared types over RPC) | End-to-end types without a spec; fast iteration | Couples client and server in one TypeScript repo; poor for third-party consumers | One TypeScript monorepo owns both sides |
| gRPC | Strong contracts, streaming, efficient | Browser support needs a proxy; heavier tooling | Service-to-service in a polyglot backend |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Clients see HTML or a plain string on 404 | No not-found handler | Register `setNotFoundHandler` through the same mapper |
| Validation failures return `500` | Error handler does not recognise the framework's validation error | Handle `error.validation` (as above) or the type provider's helper |
| Duplicate rows after a client retry | `POST` is not idempotent | Add an idempotency key or a natural unique constraint, and map `23505` to `409` |
| Page 2 repeats or skips items | Offset pagination on a changing set, or a non-unique sort | Keyset pagination with `(created_at, id)` |
| Huge response on a list endpoint | No maximum `limit` | Enforce `max(100)` in the schema |
| Webhook signature always fails | Body was parsed or re-serialised before verification | Verify against the raw bytes |
| OpenAPI shows a field the API rejects | Hand-maintained spec | Generate from route schemas |
| Stack trace visible in a response | Default framework error handler in production | Own the error handler; test that unknown errors return the generic problem |

## Related references

- `typescript-standards.md` — validation, DTOs and the strict flags the samples assume.
- `persistence.md` — the keyset query, unique-violation mapping and transaction rules behind these endpoints.
- `security.md` — authentication, authorization, CORS and rate limiting at the API edge.
- `async-concurrency.md` — retries, timeouts and queues that idempotency protects.
- `testing.md` — contract tests and error-path tests for these endpoints.
- `architecture.md` — where handlers, services and repositories sit.
