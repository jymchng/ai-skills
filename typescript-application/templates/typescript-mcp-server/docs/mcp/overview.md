# Overview

This server exposes a small notes service over the Model Context Protocol. It is a
template: the domain is deliberately simple so the MCP plumbing is easy to see and replace.

## What it exposes

| Primitive | Names                                                                                      | Document                     |
| --------- | ------------------------------------------------------------------------------------------ | ---------------------------- |
| Tools     | `server_status`, `search_notes`, `get_note`, `create_note`, `delete_note`, `reindex_notes` | [tools.md](tools.md)         |
| Resources | `app://info`; template `notes://{id}`                                                      | [resources.md](resources.md) |
| Prompts   | `summarize_notes`                                                                          | [prompts.md](prompts.md)     |

Two notes are seeded at start-up (`Welcome` and `Where the code lives`). Storage is an
in-memory repository, so data does not survive a restart; swap
`src/infrastructure/in-memory-note-repository.ts` for a real adapter behind the same
`NoteRepository` port.

## Transports

| Entry                   | Transport       | Started by                        |
| ----------------------- | --------------- | --------------------------------- |
| `dist/index.js` (`bin`) | stdio           | An MCP client, as a child process |
| `dist/http.js`          | Streamable HTTP | You (container, process manager)  |

Both build the same server through `createServer()`, so they expose identical
capabilities. See [transports.md](transports.md).

## Versions this was built and verified against

Verified on 2026-11-29:

- **MCP TypeScript SDK v2**: `@modelcontextprotocol/server` 2.4.0,
  `@modelcontextprotocol/node` 2.1.2 (runtime) and `@modelcontextprotocol/client` 2.4.0
  (tests only). The npm package `@modelcontextprotocol/sdk` 1.x is the legacy v1 line and
  is not used.
- **MCP specification revision 2026-07-28.** The SDK handler also serves clients speaking
  the 2025 protocol revisions from the same factory; the integration tests run the protocol
  suite against both.
- Node.js 24 or newer at runtime (26 is pinned in `.node-version`), pnpm 11, TypeScript
  6.0, Zod 4, pino 10, jose 6, Vitest 5.

The SDK's v2 API is new; if you upgrade it, re-run the full test suite, because the
protocol tests are what catch behavioural drift.

## What this template does not do

- It does not issue tokens or act as an OAuth authorization server. It is a resource
  server: it validates tokens that an external issuer minted. See
  [authentication.md](authentication.md).
- stdio has no authentication. The client that spawned the process is the trust boundary.
- It has no persistence, sessions or event store; every HTTP request is independent.
