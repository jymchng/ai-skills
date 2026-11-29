# MCP servers

Building a Model Context Protocol server in TypeScript: one server definition over stdio and Streamable HTTP, tools that models call correctly, resources and prompts, bearer-token auth, tests that run the built executable, and what each transport can and cannot do when you ship it.

**Verified 2026-11-29** against: `@modelcontextprotocol/server` 2.4.0, `@modelcontextprotocol/node` 2.1.2 and `@modelcontextprotocol/client` 2.4.0 on npm; the MCP specification revision **2026-07-28**; the MCP Inspector 2.17.0 CLI; Claude Code's current MCP documentation; Cloudflare's MCP transport and Node-compatibility pages. The template in `templates/typescript-mcp-server/` passes `pnpm install --frozen-lockfile`, `format:check`, `lint`, `typecheck`, `test:coverage` (207 tests; 96.7% statements, 93.7% branches, 96.8% functions, 96.6% lines; floor 81%) and `build` from a clean copy. An earlier clean-copy pass of the same source also built the Docker image (healthy, UID 1000, exits 0 on `docker stop`) and drove the built servers through the Inspector CLI over stdio and HTTP; those two were not repeated in the final pass. **Not verified:** any run on Cloudflare Workers or Wasmer Edge, any client other than the Inspector (the Claude Code configuration comes from its documentation and was not executed against this server), and any real authorization server (tests use an in-process issuer).

## Stack

| Piece | Choice | Notes |
| --- | --- | --- |
| SDK | `@modelcontextprotocol/server` 2.x (+ `@modelcontextprotocol/node` for `node:http`) | The v2 line is current. npm's `@modelcontextprotocol/sdk` 1.x is the legacy v1 package: different imports and API; do not mix them. |
| Protocol | Spec 2026-07-28, 2025 revisions served from the same factory | The 2026 revision has `server/discover` and no `initialize`; the handler accepts both kinds of client. |
| Schemas | Zod 4 (`z.strictObject`) | The SDK takes any Standard Schema; strict objects reject unknown properties instead of dropping them. |
| Transports | stdio and Streamable HTTP | HTTP+SSE as a standalone transport is deprecated; do not build it. |
| Auth (HTTP) | `jose` 6 verifying JWTs from a remote JWKS | The server is a resource server; it never issues tokens. |
| Logging | pino 10 to **stderr** | stdout is the protocol channel on stdio. |
| Build / test | tsup 9, Vitest 5 (V8 coverage), ESLint 10, TypeScript `~6.0.3` | typescript-eslint caps TypeScript below 6.1; keep the pin until that changes. |
| Runtime | Node 24+ (`engines`), 26 pinned in `.node-version` | pnpm 11 needs `allowBuilds` for `esbuild` in `pnpm-workspace.yaml`. |

## Choosing a transport

| | stdio | Streamable HTTP |
| --- | --- | --- |
| Who runs it | The client, as a child process | You, as a service |
| Auth | None: the spawning user is the trust boundary | Bearer tokens; the server validates audience |
| Distribution | A package with a `bin` | A container or hosted app |
| Scaling | One process per client | Stateless: any instance serves any request |
| Where it cannot run | Cloudflare Workers, Wasmer Edge (no client-owned process) | Anywhere that serves HTTP, subject to runtime limits below |

Build the server once and expose it through both. The template's `createServer(deps)` is the only place primitives are registered; `src/index.ts` (stdio) and `src/http.ts` (HTTP) are thin entries.

## Layout

```
src/
  domain/ application/ infrastructure/   no MCP SDK imports (ESLint-enforced)
  server/
    create-server.ts       the one factory both transports call
    tools/ resources/ prompts/
    schemas.ts errors.ts pagination.ts
    auth/jwt-verifier.ts   JWT -> SDK AuthInfo
    middleware/rate-limit.ts
    transports/http.ts     web-standard app: fetch(Request) => Response
    transports/node-server.ts  the only node:http file
  bootstrap/               explicit composition, run-stdio.ts, run-http.ts
  config/env.ts            typed, validated environment
  observability/logger.ts  pino -> stderr
```

The protocol layer adapts; the rules live below it. Limits such as `NOTE_LIMITS.titleMax` are domain constants imported by the tool schemas, so a schema and its invariant cannot drift. Dependencies are composed once and passed explicitly; over HTTP the factory runs per request, so it must be cheap and side-effect free.

## Tools

A tool is something the model decides to call, so its metadata is the interface. Per tool:

- **`title` and `description`.** Say when to use it, what it returns, and its side effects ("Not idempotent: do not retry after a success"; "Permanent: confirm with the user first").
- **Strict input schema** with `.describe()` on every field and explicit bounds (`min`, `max`, `.int()`). Reject unknown properties.
- **Output schema** and `structuredContent`. Return the same value as JSON text too, for clients that read only `content`.
- **Annotations** (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), set honestly. They are hints that a client may show or ignore. They are **not** a permission system: enforce permissions in code.
- **Names** in `snake_case`, verb first, stable. Renaming a tool breaks every client prompt that mentions it.

```ts
server.registerTool(
  "delete_note",
  {
    title: "Delete a note",
    description: "Permanently delete one note by id. Cannot be undone; confirm with the user first.",
    inputSchema: z.strictObject({ id: NoteIdSchema }),
    outputSchema: z.object({ deleted: z.literal(true), id: z.uuid() }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    scopeChallenge: requireScopes("notes:write"),
  },
  ({ id }) => guarded("delete_note", deps.logger, async () => { /* ... */ }),
);
```

Keep the tool set small and task-shaped. Six tools that each do one job beat one tool with a `mode` argument; return summaries from list tools and let a second tool fetch the body.

### Errors

| Situation | Return |
| --- | --- |
| Input fails the schema | The SDK returns an `isError: true` result with the validation message (2.4.0) |
| Expected domain failure | `isError: true` with the domain message, written for a model to recover from |
| Unexpected exception | `isError: true` with only a reference id; log the full error with the same id |
| Bad resource id or URI | A protocol error (`InvalidParams`, resource not found): resource callbacks have no `isError` channel |
| Bad token / missing scope | HTTP 401 / 403 with `WWW-Authenticate`, before the handler runs |

Wrap every tool body in one `guarded()` helper so this mapping lives in one place. A domain error message is shown to the model verbatim, so never put a path, SQL, a connection string or a token in one.

### Long-running work

Read the progress token from `ctx.mcpReq._meta`, send `notifications/progress` through `ctx.mcpReq.notify`, and check `ctx.mcpReq.signal.aborted` between units of work. On cancellation return what finished rather than throwing. The HTTP entry also aborts that signal when the request deadline passes or the server shuts down.

## Resources and prompts

- **Resources** are context the host attaches, not actions. Use a `ResourceTemplate` for families (`notes://{id}`) with a `list` callback so clients can browse. Treat template variables as untrusted: parse them with a schema that makes bad input unrepresentable (a UUID cannot contain `../`) rather than filtering strings. If a resource must read files, resolve against a fixed root and reject escapes.
- **Prompts** are user-invoked templates (often slash commands). When a prompt embeds stored or third-party text, fence it and tell the model it is data. That lowers prompt-injection risk; it does not remove it, so do not give the resulting conversation more privilege than the text's author has.

## stdio rules

1. Nothing but protocol messages on stdout. A single `console.log` corrupts the stream the client is parsing. Enforce it three ways: `no-console` as an ESLint error, pino writing to fd 2, and a test that spawns the built file and asserts every stdout line is JSON-RPC.
2. Validate configuration first; on failure write a readable message to **stderr** and exit 1.
3. Exit 0 when the client closes stdin or on `SIGINT` / `SIGTERM`.
4. Read only the variables stdio needs. A stray `PORT` in the client's environment must not break start-up.
5. Give the file a shebang and keep it executable (`bin`); test both.

## Streamable HTTP rules

The SDK's handler trusts its caller. It validates no `Host`, no `Origin` and no token, so the order in front of it is yours and must be fixed and reviewable:

```
GET /health (no Host check, for platform probes)
Host check -> metadata route -> path == /mcp -> Origin check
  -> bearer auth -> rate limit -> deadline (POST) -> SDK handler
```

| Control | Implementation | Status |
| --- | --- | --- |
| DNS rebinding | `hostHeaderValidationResponse` against `ALLOWED_HOSTS`; `originValidationResponse` (rejects `null`) | 403 |
| Authentication | `requireBearerAuth` with a JWT verifier | 401 + `WWW-Authenticate` |
| Authorisation | Base scopes at the gate; per-tool `scopeChallenge: requireScopes(...)` | 403 `insufficient_scope` |
| Body size | `maxRequestBodySize` on the handler and the Node adapter | 413 |
| Deadline | `AbortController` combined with the request signal, covering the **whole** exchange | 504, or stream cut off |
| Rate limit | A `RateLimiter` hook keyed by `clientId`; fixed-window default | 429 + `Retry-After` |
| Unexpected failure | Generic body, cause logged | 500 |
| Shutdown | Stop accepting, abort in-flight, drain, force-close after a grace period, exit 0 | |

Two traps the tests found: a deadline that only bounds time-to-first-byte never fires for a hung tool, because a 2025-era client gets an event stream immediately; and `new Request(url)` carries no `Host` header, so in-process tests of the Host check need to set it.

Refuse to start with `AUTH_MODE=none` on a non-loopback bind. Make the `Host` allow-list explicit in production.

## Authentication

The server is an OAuth 2.1 **resource server**. The authorization server is someone else's product; you validate what it issues.

| Check | Rule |
| --- | --- |
| Algorithms | Asymmetric only (`RS*`, `PS*`, `ES*`, `EdDSA`); refuse `HS*` |
| `iss` | Equals the configured issuer |
| `aud` | Contains this server's public MCP URL (RFC 8707). A valid token for another service is refused: this is what prevents token passthrough |
| `exp` | Required |
| Scopes | `scope` string or `scp` array; check base scopes at the gate, write scopes per tool |

- Report every failure as one generic `invalid_token`; the reason helps an attacker more than a client. Never echo the token; redact `authorization` in logs.
- Serve RFC 9728 protected-resource metadata and point the 401 challenge at it, so clients can discover the authorization server.
- **Never forward the caller's token to another service.** If a tool must call an API, obtain that API's own credential.
- A stdio server has no authentication; the user who started it owns it.

## Testing

| Layer | Technique |
| --- | --- |
| Domain, application | Plain unit tests with fakes and a fixed clock |
| Protocol | The SDK client against the server over `InMemoryTransport.createLinkedPair()` for 2025-era clients; against `handler.fetch` for the 2026-07-28 era. Run one suite over both with `describe.each` |
| Real stdio | Build first (Vitest `globalSetup` runs `tsup`), spawn `dist/index.js`, connect with `StdioClientTransport` |
| HTTP | The app's `fetch` in process, plus a real socket test with a remote JWKS server |
| Security | Missing, malformed, expired, wrong-key, wrong-audience, wrong-issuer and no-`exp` tokens; insufficient scope; Host and Origin; oversized body; rate limit; path-traversal URIs; hostile prompt content; generic 500 |
| Signals | Wait for the "started" log line before sending `SIGTERM`: a signal during start-up hits Node's default action and exits null, not 0 |

`InMemoryTransport` speaks only the 2025 era; do not expect it to exercise the modern flow. Check with the **MCP Inspector CLI** as a client you did not write:

```bash
pnpm dlx @modelcontextprotocol/inspector@2.17.0 --cli node dist/index.js --method tools/list
pnpm dlx @modelcontextprotocol/inspector@2.17.0 --cli --transport http \
  --server-url http://127.0.0.1:3000/mcp --method tools/call --tool-name server_status
```

## Client configuration

Only Claude Code was checked against its documentation. Entries for other clients use the same values in their own file format: take the field names from that client's docs, not from here.

```bash
claude mcp add --transport stdio notes -- node /absolute/path/to/dist/index.js
claude mcp add --transport http notes https://mcp.example.com/mcp --header "Authorization: Bearer <token>"
```

In `.mcp.json` an entry without `type` is stdio (`command`, `args`, `env`); a URL entry needs `"type": "http"` and may use `headers`. `${VAR}` expands in `command`, `args`, `env`, `url` and `headers`, so a committed file need not hold the token.

## Packaging and deployment

- **stdio**: publish a package whose `bin` points at the built file. The template is `private` so nothing is published by accident; renaming and publishing is a deliberate step.
- **HTTP**: a multi-stage Dockerfile (build, production dependencies, runtime) on `node:<lts>-alpine`, running as the `node` user with a `HEALTHCHECK` on `/health`. Validate the image by building it, running it, checking health, hitting `/mcp` unauthenticated for a 401, and `docker stop` returning exit 0. Behind a proxy: terminate TLS there, allow-list the public `Host`, disable response buffering for `/mcp`, and keep proxy timeouts above the request deadline. An in-process rate limiter is per instance; use a shared store or the gateway for a global limit.

### Cloudflare Workers and Wasmer Edge

**stdio cannot run on either**: it needs a process whose stdin and stdout the client owns. Cloudflare presents stdio as the local transport and Streamable HTTP as the remote one, and `node:child_process` is only a stub there. Only the HTTP path is a candidate, and only the part that is web-standard: `createHttpApp()` returns `fetch(Request) => Response` and touches `node:http` nowhere; `node-server.ts` and `run-http.ts` do. A Workers or Wasmer entry would build the dependencies and call `app.fetch`. Workers run isolates (Node APIs need `nodejs_compat`, the default for compatibility dates from 2026-08-04) and keep no in-process state between requests; Wasmer Edge instances are stateless and short-lived, and its JavaScript path is WinterCG-style, not Node. **None of this was run**: pino, `jose` remote key sets and the template's code under `workerd` or WinterJS are unverified, and Cloudflare documents its own MCP hosting through the Agents SDK (`createMcpHandler`). See `deploy-cloudflare-workers.md` and `deploy-wasmer.md` before choosing.

## Alternatives and trade-offs

| Alternative | Use it when | Cost |
| --- | --- | --- |
| Legacy `@modelcontextprotocol/sdk` 1.x | You must support an existing v1 codebase | Different API; the 2026-07-28 flow is not what it targets |
| Stateful sessions with an event store | You need resumable streams or server-initiated requests across calls | Session affinity or a shared store; this template is stateless on purpose |
| An API gateway for auth and rate limiting | Several MCP servers share one policy | Keep the in-server checks anyway: the audience check is the one that stops token passthrough |
| Hosted authorization server (your IdP) | Always, for HTTP | Do not write an authorization server inside the MCP server |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Client says the server "failed to parse" or disconnects at start-up | Something wrote to stdout | Find the `console.*` or stdout write; log to stderr. The spawn test names the offending line |
| `ERR_PNPM_IGNORED_BUILDS` on install | pnpm 11 blocks build scripts until approved | `allowBuilds: { esbuild: true }` in `pnpm-workspace.yaml` |
| 403 on every HTTP request | `Host` not in `ALLOWED_HOSTS` | Add the public host name (or preserve `Host` in the proxy) |
| 401 with a token that "looks right" | `aud` is not exactly the public MCP URL, or the issuer string differs by a trailing slash | Compare `aud` and `iss` byte for byte with `PUBLIC_URL` and `JWT_ISSUER` |
| Server exits 1 at start in a container | `AUTH_MODE=none` on `0.0.0.0` | Set `AUTH_MODE=jwt` and its three companions |
| A hung tool never times out | Deadline only covers response headers | Keep the deadline over the whole exchange and pass the abort signal into the handler |
| `SIGTERM` test sees exit code `null` | Signal sent before handlers were installed | Wait for the start-up log line first |
| `typescript-eslint` peer warning with TypeScript 6.1+ | typescript-eslint 8.x caps TypeScript below 6.1 | Pin `typescript` to `~6.0.3` |
| TypeScript rejects `req` passed to `toNodeHandler` | The SDK's structural request type predates `exactOptionalPropertyTypes` | One documented cast at the adapter boundary |
| `McpServer` option `logger` fails to type-check | Not in the 2.4.0 types, though newer docs show it | Log through your own logger instead |

## Related references

- `security.md` — token handling, OWASP mapping, logging redaction.
- `architecture.md` — layering and dependency rules the MCP layer follows.
- `testing.md` — Vitest layout and coverage thresholds shared by every template.
- `async-concurrency.md` — `AbortSignal` propagation, timeouts and graceful shutdown.
- `deploy-cloudflare-workers.md` and `deploy-wasmer.md` — what each platform can host.
- `build-release-ci.md` — Docker and CI conventions for the HTTP image.
