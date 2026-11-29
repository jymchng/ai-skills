# Testing

```bash
pnpm test              # all suites
pnpm test:coverage     # with V8 coverage; fails below 81% on any metric
pnpm test:watch
```

Vitest runs everything. `tests/global-setup.ts` runs `pnpm exec tsup` once before the
suites, because some tests execute the **built** files in `dist/`. A test that only used
`src/` could not catch a broken shebang, a dependency missing from the bundle, or a stray
write to stdout.

## Layout

| Directory            | What it proves                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/`        | Domain rules, the note service, pagination, the rate limiter, env parsing, the JWT verifier, error mapping and logging redaction |
| `tests/integration/` | The server through real MCP clients and transports                                                                               |
| `tests/security/`    | Authentication, authorisation, Host/Origin, limits and hostile input over HTTP                                                   |
| `tests/helpers/`     | Fixtures, an in-process token issuer, and HTTP request builders                                                                  |

### Integration suites

- `protocol.test.ts`: the whole protocol surface (tools, annotations, resources, prompts,
  errors) driven with the SDK client. It is a `describe.each` over both protocol eras
  (2025 revisions and 2026-07-28), so one set of assertions covers both.
- `lifecycle.test.ts`: progress notifications and cancellation for `reindex_notes`.
- `stdio-inprocess.test.ts`: the stdio entry on in-memory streams: protocol on stdout and
  diagnostics on stderr, a tool call end to end, exit 0 on `SIGTERM` and `SIGINT`, and
  exit 1 with nothing on stdout when configuration is invalid.
- `stdio-process.test.ts`: spawns the built `dist/index.js` and `dist/http.js` as child
  processes. Asserts the shebang and executable bit, a full session through the SDK's
  `StdioClientTransport`, that stdout contains only JSON-RPC, exit code 1 on bad
  configuration, exit 0 on `SIGTERM`, and that the HTTP build listens, answers `/health`
  and drains on `SIGTERM`.
- `http-server.test.ts`: the HTTP transport over real sockets with the SDK's client,
  including a remote JWKS server and `runHttp` end to end.

### Security suites

`http-auth.test.ts` covers: no token, malformed header, non-JWT, unknown signing key,
expired token, token without `exp`, wrong audience, wrong issuer, insufficient scope
(base and per-tool), no echo of the token, protected-resource metadata, Host and Origin
rejection including `null`, oversized body (413), rate limiting with per-caller quotas
(429), request deadline (504 and cut-off streams), `/health`, unknown paths, and a generic
500 that leaks nothing.

`input-handling.test.ts` covers: over-long text, out-of-range and wrongly typed page sizes,
forged cursors, undefined properties, oversized bodies at the schema, markup stored as
inert text, only the documented note fields being exposed, resource-URI attacks (`../`,
encoded and NUL-terminated variants, backslashes, empty and wildcard ids, non-UUID ids,
unregistered `file://` URIs), and that note bodies are fenced as data in the prompt and
returned as plain data by `get_note`.

## Coverage

`vitest.config.ts` uses the V8 provider with thresholds of **81** for lines, functions,
branches and statements, and `reportOnFailure` so the report prints even when it fails.
`src/index.ts` and `src/http.ts` are excluded: they are two-line entry points whose real
behaviour (`runStdio`, `runHttp`) is covered in-process, and the spawn tests exercise the
built copies, which V8 cannot attribute back to source. Nothing else is excluded.

Measured on 2026-11-29 from a clean copy: statements 96.67%, branches 93.65%, functions
96.82%, lines 96.63% (207 tests in 14 files).

## Writing tests

- Test behaviour through the protocol, not private functions: use the SDK client against
  `createServer(deps)` or the HTTP app.
- Build dependencies with `makeDeps()` from `tests/helpers/fixtures.ts` (fixed clock, no
  I/O). Do not use real time or the network except in the suites that need sockets.
- Tokens come from `createTestIssuer()` in `tests/helpers/tokens.ts`, an in-process ES256
  issuer; never commit a real key or token.
- A security-relevant change needs a test that fails without it.
