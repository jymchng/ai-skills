# Architecture

The protocol is a thin adapter around an application that knows nothing about MCP. That
keeps the business rules testable without a client and lets the protocol layer change
(SDK upgrade, a different transport) without touching them.

## Layers

```text
src/
  domain/          Note, NOTE_LIMITS, DomainError, ports (NoteRepository, Clock)
  application/     note-service: search, get, create, remove, count, reindex
  infrastructure/  in-memory-note-repository (implements the port)
  server/          MCP layer
    create-server.ts      the one factory both transports call
    tools/ resources/ prompts/
    schemas.ts            Zod schemas shared by tools and resources
    errors.ts             guarded(), structured(), toolError()
    pagination.ts         opaque cursors
    auth/jwt-verifier.ts  JWT -> SDK AuthInfo
    middleware/rate-limit.ts
    transports/           http.ts (web-standard app), node-server.ts, stdio.ts
  bootstrap/       dependencies.ts (composition), run-stdio.ts, run-http.ts
  config/env.ts    typed, validated environment
  observability/   logger.ts (pino to stderr)
  index.ts         stdio entry          http.ts   HTTP entry
```

**Dependency rule.** `domain`, `application` and `infrastructure` may not import
`@modelcontextprotocol/*` or `src/server`. ESLint (`no-restricted-imports`) fails the build
if they do. Limits such as `NOTE_LIMITS.titleMax` live in the domain and the tool schemas
import them, so the schema and the invariant cannot drift apart.

**Composition.** `createDependencies()` builds the service, logger, clock and server info
once and returns an `AppDependencies` object that is passed explicitly to every
registration function. There are no module-level singletons. Tests build their own with
fixed clocks and empty repositories.

## One server, two transports

`createServer(deps)` constructs an `McpServer`, registers tools, resources and prompts, and
returns it. Over stdio it is called once. Over HTTP the SDK handler calls it per request,
so it must stay cheap: create expensive things once in `AppDependencies` and close over
them.

## HTTP request path

`createHttpApp()` returns a web-standard `fetch(Request): Promise<Response>`, so it is not
tied to Node. `node-server.ts` is the only file that imports `node:http`; it adapts the
app with the SDK's `toNodeHandler`.

```text
GET /health  ---------------------------------------------> 200 {"status":"ok"}
other:  Host check  ->  protected-resource metadata route (jwt mode)
        -> path must be /mcp  ->  Origin check  ->  bearer auth
        -> rate limit  ->  deadline (POST)  ->  SDK handler
```

The SDK handler trusts its caller and validates none of these, so each check lives in this
file in a fixed, reviewable order. Details: [transports.md](transports.md) and
[authentication.md](authentication.md).

## Error mapping

| Situation                       | Result                                                                   |
| ------------------------------- | ------------------------------------------------------------------------ |
| Input fails the tool's schema   | `isError: true` result with the validation message (SDK 2.4.0 behaviour) |
| `DomainError` in a tool         | `isError: true` result carrying the domain message verbatim              |
| Any other exception in a tool   | `isError: true` with a reference id; full error logged, details hidden   |
| Bad resource id / missing note  | Protocol errors (`InvalidParams`, resource-not-found)                    |
| Bad token / wrong scope         | HTTP 401 / 403 with `WWW-Authenticate`                                   |
| Unexpected failure serving HTTP | Generic `500` JSON-RPC error; the cause is logged only                   |

`isError` results are for failures the model can read and recover from; protocol errors are
for the host application. Never write internals into a domain error message: it is shown.

## Logging

pino writes JSON to **stderr** only. stdout carries the protocol in the stdio entry, so a
single stray line there would corrupt it. `no-console` is an ESLint error and a spawned
test proves stdout contains only JSON-RPC. Authorization values and tokens are redacted.

## Lifecycle

Both entries validate configuration first and exit 1 with a readable message on stderr if
it is wrong. On `SIGINT` or `SIGTERM` they stop, drain and exit 0. The HTTP server aborts
in-flight exchanges, closes idle sockets, and force-closes the rest after a grace period
(10 seconds by default). `reindex_notes` shows the cancellation contract: it watches
`ctx.mcpReq.signal` and returns what it finished.
