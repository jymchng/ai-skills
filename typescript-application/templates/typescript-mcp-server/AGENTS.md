# AGENTS.md

Rules for anyone changing this MCP server. Authoritative; `CLAUDE.md` only imports it.

## Commands

```bash
pnpm install --frozen-lockfile
pnpm format:check && pnpm lint && pnpm typecheck
pnpm test                 # rebuilds dist/, then runs unit + integration + security suites
pnpm test:coverage        # same, with V8 coverage and the 81% floor
pnpm build                # dist/index.js (stdio, shebang) and dist/http.js
pnpm mcp:inspect          # MCP Inspector against the built stdio server
```

Run each gate on its own and read its own exit code. Piping a gate through `tail` or
`head` reports the pipe's status, so a failing gate looks green.

## Layout and the dependency rule

`src/domain`, `src/application` and `src/infrastructure` must not import
`@modelcontextprotocol/*` or anything under `src/server`; ESLint enforces it. Protocol
concerns (schemas, annotations, error mapping, auth, transports) live under `src/server`.
Dependencies are composed once in `src/bootstrap/dependencies.ts` and passed explicitly:
no module-level singletons, no service locator.

## Invariants

1. **stdout belongs to the protocol.** Nothing but JSON-RPC may be written to stdout in
   the stdio entry. Log with `deps.logger` (pino, stderr). `no-console` is an ESLint error
   and `tests/integration/stdio-process.test.ts` proves stdout stays clean.
2. **One server definition.** `createServer()` in `src/server/create-server.ts` is the
   only place primitives are registered; both transports call it.
3. **Every tool** has a `title`, a description that says when to use it and its side
   effects, a strict input schema (`z.strictObject`), an output schema, and honest
   annotations. Annotations are hints for clients, never a security control: enforce
   permissions in code.
4. **Errors**: wrap tool bodies in `guarded()`. Domain errors reach the model verbatim;
   anything else is logged with a reference id and the caller sees only the id. Never put
   stack traces, paths, SQL or tokens in a message.
5. **Untrusted input.** Tool arguments, resource URIs, note bodies and prompt arguments are
   untrusted. Validate at the boundary; a resource id is a UUID, so path traversal is
   unrepresentable rather than filtered.
6. **HTTP order is fixed**: route, Host check, Origin check, bearer auth, rate limit,
   deadline, handler. The SDK handler validates none of these itself.
7. **Never accept a token not issued for this server** (audience must equal the public MCP
   URL) and never forward a client's token to another service.
8. **Strict TypeScript stays on**: `strict`, `noUncheckedIndexedAccess`,
   `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`.
9. **Coverage floor 81%** on lines, functions, branches and statements in
   `vitest.config.ts`. Do not lower it and do not exclude real logic to reach it.
10. **Documentation describes only what exists.** If you add or remove a tool, resource,
    prompt, variable or script, update `docs/mcp/` and the README in the same change.

## Adding a tool

1. `src/server/tools/<name>.ts` exporting `register<Name>Tool(server, deps)`: strict input
   schema, output schema, annotations, a handler wrapped in `guarded()` that returns
   `structured(...)`. Put business rules in `src/application` or `src/domain`, not here.
2. Register it in `src/server/tools/index.ts`.
3. A write or destructive tool also sets `scopeChallenge: requireScopes(WRITE_SCOPE)`.
4. Tests: a success path and a validation failure in `tests/integration/protocol.test.ts`
   style, and a security case in `tests/security/` if it changes data.
5. Add it to `docs/mcp/tools.md`.

## Do not

- Publish the package or deploy from validation. `package.json` is `private`.
- Commit `.env`, `node_modules`, `dist` or `coverage`.
- Add a dependency without checking its current version and that it works on Node 24 and 26.
