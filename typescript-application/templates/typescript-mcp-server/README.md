# typescript-mcp-server

A production-shaped [Model Context Protocol](https://modelcontextprotocol.io) server in
TypeScript. One server definition is exposed over two transports:

- **stdio**: launched by a local MCP client as a child process (`dist/index.js`, also the
  package `bin`).
- **Streamable HTTP**: a network service with bearer-token (JWT) authentication, Host and
  Origin validation, a request-size limit, a request deadline, a rate-limit hook and
  graceful shutdown (`dist/http.js`).

The domain is a small notes service. It exists to show every MCP primitive wired up
properly, not to be a product: replace it with your own.

| Primitive | What is implemented                                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| Tools     | `server_status`, `search_notes`, `get_note`, `create_note`, `delete_note`, `reindex_notes` (progress and cancellation) |
| Resources | `app://info`, and the `notes://{id}` template with listing                                                             |
| Prompts   | `summarize_notes`                                                                                                      |

Built on the TypeScript SDK v2 (`@modelcontextprotocol/server` 2.4.0, MCP spec revision
2026-07-28, which also serves 2025-era clients). Details and the verification date are in
[`docs/mcp/overview.md`](docs/mcp/overview.md).

## Quick start

Requires Node.js 24 or newer (the repository pins 26 in `.node-version`) and pnpm 11.

```bash
pnpm install
pnpm build
pnpm mcp:inspect        # opens the MCP Inspector against the built stdio server
```

Run the transports directly:

```bash
pnpm start              # stdio: waits for a client on stdin/stdout
pnpm start:http         # HTTP on 127.0.0.1:3000, endpoint /mcp, health at /health
pnpm dev                # stdio with reload (tsx watch)
pnpm dev:http           # HTTP with reload
```

Configuration is read from environment variables only. Copy `.env.example` for the full,
commented list, and see [`docs/mcp/transports.md`](docs/mcp/transports.md).

## Scripts

| Script                              | Does                                                            |
| ----------------------------------- | --------------------------------------------------------------- |
| `pnpm build`                        | Bundle `src/index.ts` and `src/http.ts` into `dist/` (tsup)     |
| `pnpm format` / `pnpm format:check` | Prettier write / check                                          |
| `pnpm lint`                         | ESLint (type-aware, `no-console` is an error)                   |
| `pnpm typecheck`                    | `tsc --noEmit` under the strict flags                           |
| `pnpm test` / `pnpm test:watch`     | Vitest: unit, integration and security suites                   |
| `pnpm test:coverage`                | Vitest with V8 coverage; thresholds are 81% on all four metrics |
| `pnpm mcp:inspect`                  | MCP Inspector (pinned version) on the built stdio server        |

`pnpm test` rebuilds `dist/` first, because some tests spawn the built executables the way
a client does.

## Connect a client

Claude Code, local stdio server (the path must point at your built file):

```bash
claude mcp add --transport stdio notes -- node /absolute/path/to/typescript-mcp-server/dist/index.js
```

Claude Code, remote server with a bearer token:

```bash
claude mcp add --transport http notes https://mcp.example.com/mcp \
  --header "Authorization: Bearer <token>"
```

More, including `.mcp.json` entries and the Inspector CLI, in
[`docs/mcp/development.md`](docs/mcp/development.md).

## Docker

```bash
docker build -t typescript-mcp-server .
docker run --rm -p 3000:3000 \
  -e AUTH_MODE=jwt \
  -e JWT_ISSUER=https://auth.example.com \
  -e JWKS_URI=https://auth.example.com/.well-known/jwks.json \
  -e PUBLIC_URL=https://mcp.example.com/mcp \
  -e ALLOWED_HOSTS=mcp.example.com \
  typescript-mcp-server
```

The image runs the HTTP entry as the unprivileged `node` user and has a `HEALTHCHECK`
against `/health`. It binds `0.0.0.0`, so it refuses to start with `AUTH_MODE=none`.
See [`docs/mcp/deployment.md`](docs/mcp/deployment.md).

## Layout

```text
src/
  domain/          entities, invariants, ports      no SDK, no I/O
  application/     use cases (note service)         no SDK
  infrastructure/  adapters (in-memory repository)  no SDK
  server/          the MCP layer: tools, resources, prompts, auth, transports
  bootstrap/       composition and process entry points
  config/          typed, validated environment
  observability/   pino logger writing to stderr
  index.ts         stdio entry (shebang)
  http.ts          HTTP entry
tests/
  unit/  integration/  security/  helpers/
docs/mcp/          documentation of what is implemented
```

## What has been validated

Checked on 2026-11-29 from a clean copy of this directory:

- **Final pass:** `pnpm install --frozen-lockfile`, `format:check`, `lint`, `typecheck`,
  `test:coverage` (207 tests; statements 96.67%, branches 93.65%, functions 96.82%, lines
  96.63%; the floor is 81%) and `build` all exit 0. The suite includes a smoke test that
  spawns the built stdio server and drives it with the SDK client (list tools, call a
  tool, read a resource).
- **Earlier pass, same source** (only test timeouts and documentation changed since): the
  built stdio and HTTP servers driven through the MCP Inspector 2.17.0 CLI, and the Docker
  image built, run, health-checked and stopped with exit 0. These were **not re-run** in
  the final pass.

**Not run:** anything on Cloudflare Workers or Wasmer Edge; any client other than the
Inspector (the Claude Code configuration is copied from its documentation, not executed
against this server); a real authorization server (tests use an in-process token issuer);
`npm publish`.

## Documentation

[`overview`](docs/mcp/overview.md) · [`architecture`](docs/mcp/architecture.md) ·
[`tools`](docs/mcp/tools.md) · [`resources`](docs/mcp/resources.md) ·
[`prompts`](docs/mcp/prompts.md) · [`authentication`](docs/mcp/authentication.md) ·
[`transports`](docs/mcp/transports.md) · [`development`](docs/mcp/development.md) ·
[`testing`](docs/mcp/testing.md) · [`deployment`](docs/mcp/deployment.md)

`AGENTS.md` holds the rules for anyone, human or agent, changing this code.
