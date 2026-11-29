# Transports

Both transports serve the same server built by `createServer()`.

## stdio (`dist/index.js`)

The client launches the process and speaks newline-delimited JSON-RPC over its stdin and
stdout. The file starts with `#!/usr/bin/env node` and is the package `bin`, so after
installation the command is `typescript-mcp-server`.

Rules the code follows, because the client parses stdout:

- **Nothing but protocol messages is written to stdout.** Logs go to stderr (pino), and so
  does a configuration failure.
- The process exits `0` when the client closes stdin or on `SIGINT` / `SIGTERM`, and `1`
  with a readable message on stderr when configuration is invalid.
- Only `NODE_ENV` and `LOG_LEVEL` are read. HTTP variables are ignored, so a stray `PORT`
  in the client's environment cannot break start-up.

A real child-process test (`tests/integration/stdio-process.test.ts`) drives the built file
with the SDK's `StdioClientTransport` and asserts the stdout rule.

## Streamable HTTP (`dist/http.js`)

A single MCP endpoint, `/mcp`. POST carries requests; other methods are passed to the SDK
handler, which decides what it supports. Plus:

| Path                                            | Purpose                                                 |
| ----------------------------------------------- | ------------------------------------------------------- |
| `GET /health`                                   | Liveness: `200 {"status":"ok"}`. No Host check, no auth |
| `GET /.well-known/oauth-protected-resource/mcp` | RFC 9728 metadata (only in `jwt` mode)                  |
| `/mcp`                                          | The MCP endpoint                                        |
| anything else                                   | `404 {"error":"not_found"}`                             |

### Pipeline and status codes

| Step                                                      | Rejection                         | Status |
| --------------------------------------------------------- | --------------------------------- | ------ |
| Host check against `ALLOWED_HOSTS`                        | Host not allow-listed             | 403    |
| Path must equal `/mcp`                                    | Unknown path                      | 404    |
| Origin check (`ALLOWED_ORIGINS`, default `ALLOWED_HOSTS`) | Origin not allow-listed or `null` | 403    |
| Bearer authentication (`jwt` mode)                        | Missing/invalid/expired token     | 401    |
| Required scopes                                           | Missing scope                     | 403    |
| Rate limit per caller                                     | Over the limit; `Retry-After` set | 429    |
| Request body size (`MAX_REQUEST_BYTES`)                   | Body too large                    | 413    |
| Deadline (`REQUEST_TIMEOUT_MS`)                           | Exchange took too long            | 504    |
| Anything unexpected                                       | Generic body, cause logged only   | 500    |

The 429, 500 and 504 responses are written by this server with a JSON-RPC shaped body
(`{"jsonrpc":"2.0","error":{...},"id":null}`) so MCP clients that parse it see a protocol
error. The Host, Origin, authentication and body-size rejections come from the SDK's
helpers and keep their own bodies.

### Deadline and cancellation

Each POST gets an `AbortController` that fires after `REQUEST_TIMEOUT_MS`. The signal is
combined with the connection's own signal and handed to the SDK, so handlers see it as
`ctx.mcpReq.signal` and should stop work when it aborts. If the response has not started
it becomes `504`; if the SDK already began streaming, the stream is cut off. Only POST
requests get this deadline: other methods go straight to the SDK handler, because a
long-lived stream must not be cut off by a per-request timer.

### Stateless

Each request builds its own server through the factory and shares nothing with the next,
so any instance can serve any request and no session affinity is needed. The rate limiter
is the one in-process state; see [deployment.md](deployment.md).

### Protocol versions

The SDK handler accepts clients speaking the 2026-07-28 revision (which discovers server
capabilities with `server/discover` and has no `initialize` step) and clients speaking
2025 revisions. The integration suite runs the same protocol tests against both.

## Configuration

Read from `process.env` once at start-up and validated with Zod. An empty value counts as
unset.

| Variable                | Default                     | Applies to | Meaning                                                |
| ----------------------- | --------------------------- | ---------- | ------------------------------------------------------ |
| `NODE_ENV`              | `development`               | both       | `development`, `test` or `production`                  |
| `LOG_LEVEL`             | `info`                      | both       | `trace` to `fatal`, or `silent`; written to stderr     |
| `HOST`                  | `127.0.0.1`                 | HTTP       | Bind address                                           |
| `PORT`                  | `3000`                      | HTTP       | Bind port (`0` picks a free port)                      |
| `PUBLIC_URL`            | unset                       | HTTP       | Public URL of `/mcp`; required in `jwt` mode           |
| `ALLOWED_HOSTS`         | `localhost,127.0.0.1,[::1]` | HTTP       | Accepted `Host` names, comma separated                 |
| `ALLOWED_ORIGINS`       | empty (use `ALLOWED_HOSTS`) | HTTP       | Accepted browser `Origin` host names                   |
| `MAX_REQUEST_BYTES`     | `1048576`                   | HTTP       | Largest request body, 1024 to 64 MiB                   |
| `REQUEST_TIMEOUT_MS`    | `30000`                     | HTTP       | Per-POST deadline, 100 to 600000                       |
| `RATE_LIMIT_PER_MINUTE` | `120`                       | HTTP       | Requests per caller per minute; `0` disables           |
| `AUTH_MODE`             | `none`                      | HTTP       | `none` or `jwt`                                        |
| `JWT_ISSUER`            | unset                       | HTTP       | Expected `iss`; required in `jwt` mode                 |
| `JWKS_URI`              | unset                       | HTTP       | Where signing keys are fetched; required in `jwt` mode |
| `REQUIRED_SCOPES`       | `mcp`                       | HTTP       | Scopes every request must carry, comma separated       |

Start-up refuses `AUTH_MODE=none` on any non-loopback `HOST`.
