# AGENTS.md

Instructions for AI coding agents working in this repository. `CLAUDE.md` imports this file;
if they ever disagree, this file is correct.

## What this is

A Hono + Zod HTTP API for Cloudflare Workers (deployable to Wasmer Edge with caveats). One
example module, `notes`, shows routes, validation, auth, errors and a swappable store. Replace
it; do not extend the example into your product.

## Commands

Run these, in this order, before saying a change works. Read each exit code yourself; do not pipe
a gate through `tail` or `head`.

```bash
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:coverage
pnpm build
```

`pnpm test:unit` runs only the Node tests (seconds). `pnpm test:workers` runs only the tests inside
the Workers runtime (the first request takes several seconds). `pnpm format` fixes formatting.
After any edit to `wrangler.jsonc`, run `pnpm types`.

## Layout and boundaries

| Path                        | Rule                                                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`              | Wiring only. No business logic.                                                                                                  |
| `src/app.ts`                | Middleware, health routes, the single error handler.                                                                             |
| `src/lib/`                  | Framework-neutral helpers. Must not import from `src/modules/`.                                                                  |
| `src/modules/<name>/`       | `schemas.ts` (Zod), `store.ts` (interface + implementations), `routes.ts` (HTTP). Routes depend on the store **interface** only. |
| `tests/unit/`               | Node tests through `app.request(path, init, env)` with `makeEnv()` and `makeApp()`.                                              |
| `tests/workers/`            | Tests inside workerd via `exports.default.fetch`.                                                                                |
| `worker-configuration.d.ts` | Generated and git-ignored. Never edit or commit it.                                                                              |

## Rules

1. **TypeScript stays strict.** Do not weaken `tsconfig.json`. No `any`, no `!`, no unexplained
   `as`. Validate unknown data with Zod instead of asserting it.
2. **Validate every boundary** with `validate("json" | "query" | "param", schema)` or
   `getConfig(env)`. Schemas for request bodies use `z.strictObject` so unknown fields fail.
3. **One error envelope.** Throw `AppError` (or let Hono's `HTTPException` surface); never build
   an error `Response` by hand. Put anything internal in `AppError.internal`, which only the log
   sees.
4. **No Node-only APIs in `src/`** (`node:*`, `Buffer`, `process`, `fs`). They fail in Workers.
   If you need a Node API, confirm it is supported for the `compatibility_date` first.
5. **No secrets in `wrangler.jsonc` `vars`, in code or in logs.** Secrets are declared in
   `secrets.required` and set with `wrangler secret put`.
6. **Bindings are not inherited by environments.** When you add a binding or var, add it to the
   top level _and_ to `env.staging` and `env.production`, then run `pnpm types`.
7. **Do not change `compatibility_date` casually.** Bump it as its own change, with the suite
   green, after reading the compatibility-flags page.
8. **Never deploy from here without being asked.** `pnpm build` is a dry run and is always safe;
   `pnpm deploy:staging`, `pnpm deploy:production`, `wrangler secret put` and `wasmer deploy`
   change remote state.
9. **Coverage floor is 81%** on all four metrics (`vitest.config.ts`). Do not lower it or exclude
   real logic to reach it; add tests.
10. **Update docs with behaviour.** A new route, script or binding changes `README.md` and, if it
    affects deployment, `docs/deployment/`. Only document commands that exist in `package.json`.

## Adding an endpoint

1. Schema in `src/modules/<name>/schemas.ts`.
2. Store method on the interface and every implementation.
3. Route in `routes.ts` using `validate(...)`; guard mutations with `requireApiToken`.
4. Unit tests for success, validation failure, auth failure and not-found; a workers test if the
   route touches a runtime-specific API.
5. `pnpm format && pnpm lint && pnpm typecheck && pnpm test:coverage && pnpm build`.

## Git

Conventional, imperative commit messages that say why. Never commit `.dev.vars`, `.wrangler/`,
`dist/`, `coverage/`, `node_modules/` or `worker-configuration.d.ts`.
