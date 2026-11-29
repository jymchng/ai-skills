# Deploying to Cloudflare Workers

Wrangler 4, `wrangler.jsonc`, generated types, per-environment bindings and a CI path that never exposes deploy credentials to pull requests, demonstrated by `templates/typescript-worker/`.

**Verified 2026-11-29** against: Wrangler 4.169.0 (4.169.1 was published the same day; the template pins 4.169.0 because pnpm 11 holds back packages younger than a day), workerd 1.20261127.1, `@cloudflare/vitest-plugin` 1.10.0, and the Cloudflare Workers documentation. The template's gates were run from a clean copy: install, format, lint, typecheck, Node and Workers-runtime tests with 96.96/84.81/100/96.85% statements/branches/functions/lines coverage, `wrangler deploy --dry-run` for both environments, and a local `wrangler dev` smoke test. **Not run:** a real deployment (no account was touched).

## Is this app a fit?

Workers run in `workerd`, not Node. Decide before porting, not after.

| Question | Workers answer |
|---|---|
| Node built-ins (`node:crypto`, `node:buffer`, `node:stream`, …)? | Many are native. For `compatibility_date` 2026-08-04 or later `nodejs_compat` and `nodejs_compat_v2` are on by default; earlier dates need `compatibility_flags: ["nodejs_compat"]`. Some modules are import-only stubs that throw when called. |
| Filesystem, child processes, native add-ons, raw UDP? | No. Rewrite or choose another target. |
| Raw TCP (database drivers)? | Not as in Node. Use Hyperdrive for PostgreSQL/MySQL, D1, or an HTTP-based database. Test the driver in the deployed runtime. |
| Long-running process, in-memory state, local disk? | No. Instances are short-lived and not shared; state belongs in KV, D1, R2, Durable Objects or an external database. |
| CPU-heavy requests? | Per-invocation CPU time is capped (10 ms on Free, up to 5 minutes on Paid per the limits page); waiting on `fetch`/KV/database does not count. |
| WebSockets, streaming, MCP over Streamable HTTP? | Supported; stateful coordination wants Durable Objects. |

Limits change; read <https://developers.cloudflare.com/workers/platform/limits/> for your plan. As of the check date: 128 MB memory, 1 s startup, 64 MiB Worker size, 50 subrequests per request on Free (10,000 Paid), 64/128 environment variables per Worker, 30 days of version retention.

Prefer Workers-native APIs over compatibility shims. Do not enable flags to paper over an architecture that does not fit.

## Stack

| Piece | Choice | Notes |
|---|---|---|
| CLI | `wrangler` as a pinned **dev dependency** | Never a global install; the lockfile fixes the version. |
| Framework | Hono | Portable (`app.fetch`), runs on Workers, Node and WinterCG runtimes. Raw `fetch(request, env, ctx)` is fine for tiny Workers. |
| Validation | Zod, via `@hono/zod-validator` | At every boundary, including `env`. |
| Config | `wrangler.jsonc` with `$schema` | JSONC allows comments; the schema ships in `node_modules/wrangler/config-schema.json`. |
| Types | `wrangler types` | Generates `Env` and runtime types for your date and flags. Not `@cloudflare/workers-types`. |
| Tests | Vitest 4 + `@cloudflare/vitest-plugin` | The plugin supersedes `@cloudflare/vitest-pool-workers`; it supports Vitest `^4.1.0 \|\| ^5.0.0`. |

## Configuration

Required to deploy: `name`, `main`, `compatibility_date`.

```jsonc
{
  "$schema": "./node_modules/wrangler/config-schema.json",
  "name": "typescript-worker",
  "main": "src/index.ts",
  "compatibility_date": "2026-11-29",
  "observability": { "enabled": true, "head_sampling_rate": 1 },
  "vars": { "APP_NAME": "typescript-worker" },
  "secrets": { "required": ["API_TOKEN"] },
  "env": {
    "production": {
      "name": "typescript-worker-production",
      "vars": { "APP_NAME": "typescript-worker" },
      "secrets": { "required": ["API_TOKEN"] },
      "observability": { "enabled": true, "head_sampling_rate": 0.25 }
    }
  }
}
```

| Rule | Why |
|---|---|
| `compatibility_date` is a decision, not boilerplate | It opts into runtime behaviour changes. Set it to the current date when starting, then bump it as its own change: read the compatibility-flags page, run the suite, deploy. Do not leave it years old, and do not advance it automatically. |
| Declare bindings, `vars` and secrets **per environment** | They are non-inheritable keys. An environment that does not repeat a KV binding simply has none. |
| `secrets.required` lists names, never values | Wrangler validates them in `dev` and on deploy, uses them as the type source, and fails a deploy if one is missing on the target Worker. |
| Environments are separate Workers | `env.staging` deploys as `<name>-staging` (or its own `name`), with its own versions, logs and secrets. Always pass `--env`; the dry run warns when you do not. |
| Never put secrets in `vars` | `vars` is plaintext in the file and in the dashboard. |
| `observability` | `head_sampling_rate` is 0 to 1. Lower it in production if volume or cost matters. |

## Types

```bash
pnpm exec wrangler types          # writes worker-configuration.d.ts
```

The file contains your `Env` (vars, secrets and bindings; with several environments it also emits `StagingEnv`-style interfaces and a union) plus runtime types for the configured date and flags. It is generated: do not edit it, and regenerate after every config change. Either commit it or git-ignore it and regenerate in the scripts that need it; the template ignores it (it is about 650 KB) and runs `pnpm types` before `lint` and `typecheck`. Add the file and, with Node compatibility, `@types/node` to `tsconfig.json`'s `types`. Put custom types in source files.

## Local development and tests

```bash
pnpm exec wrangler dev --port 8787      # workerd with local bindings; secrets from .dev.vars
```

| Test layer | Runs in | Covers | Coverage |
|---|---|---|---|
| Unit | Node, `app.request(path, init, env)` | Routing, validation, auth, errors, logging | Measured by V8 |
| Workers | workerd via `cloudflareTest()` and `exports.default.fetch` | Runtime APIs, `compatibility_date`, bindings, a Node-only API slipping in | **Not measurable**: V8 coverage cannot instrument workerd |

Keep both as separate Vitest projects and enforce the coverage floor on the Node project. Test-pool details worth knowing (all observed): the first request takes several seconds, so raise `testTimeout`; secrets listed in `secrets.required` are read from the environment or `.dev.vars` (set `process.env.API_TOKEN` in `vitest.config.ts`), otherwise the pool warns they are missing.

## Bindings

| Need | Binding | Config key | Notes |
|---|---|---|---|
| Read-heavy key-value | Workers KV | `kv_namespaces` | Eventually consistent. |
| Relational data | D1 | `d1_databases` | SQLite; `database_name` and `database_id` required. |
| Existing PostgreSQL | Hyperdrive | `hyperdrive` | Pooling and caching in front of your database; use a Workers-compatible driver. |
| Objects and files | R2 | `r2_buckets` | S3-compatible. |
| Coordination, WebSockets, per-entity state | Durable Objects | `durable_objects`, `exports` | Single-writer semantics. |
| Reliable background work | Queues | `queues.producers` / `queues.consumers` | At-least-once; make consumers idempotent. |
| Scheduled work | Cron Triggers | `triggers.crons` | `crons: []` disables; commenting the key does not. |
| Static assets | Assets | `assets` | |
| Worker-to-Worker | Service bindings | `services` | In an environment, target `<worker>-<env>`. |

Do not adopt every binding by default. Do not migrate a working PostgreSQL application to D1 to simplify deployment; use Hyperdrive and test the deployed connection.

**`ctx.waitUntil()`** extends a request's life for up to 30 seconds after the response, shared across all `waitUntil` calls; unfinished promises are cancelled with a logged warning. It is for logging, analytics and cache writes. Work that must survive failures and retries belongs in a Queue.

## Secrets

```bash
pnpm exec wrangler secret put API_TOKEN --env staging      # prompts for the value
pnpm exec wrangler secret list --env staging
pnpm exec wrangler secret bulk secrets.json --env staging  # file stays out of git
```

Use a separate value per environment. Local development reads `.dev.vars` (or `.env`; use one, not both), and `.dev.vars.<env>` per environment. Git-ignore all of them.

## MCP servers on Workers

Cloudflare's remote-MCP guide builds the server with `createMcpHandler` from the Agents SDK over **Streamable HTTP**; the handler is stateless (a fresh `McpServer` per request), so anything that must outlive a request goes in KV, D1 or a Durable Object. The older `McpAgent` API is deprecated. A server designed for stdio and a persistent Node process does not move unchanged: no local filesystem, no stdio transport. Test tool calls, auth and concurrent sessions in the deployed runtime. See `mcp-servers.md`.

## Frameworks and static assets

Use the framework's official Cloudflare integration (Next.js, React Router, SvelteKit, Astro, …) and check each feature (SSR, middleware, streaming, image optimisation) against that integration rather than assuming parity. For a static front end set `assets`, verify SPA fallback and cache headers, and test production asset paths.

## Domains and routes

Every Worker can have a `workers.dev` URL (`workers_dev`). For your own domain use `routes` or custom domains in the config, so the setup is reviewable and not a dashboard-only change. Document the DNS records and the TLS behaviour, and give staging its own hostname.

## Deploy, versions, rollback

| Command | Effect |
|---|---|
| `wrangler deploy --dry-run --env <e> --outdir dist` | Bundles and validates; **deploys nothing**, needs no credentials. The safe CI gate. |
| `wrangler deploy --env <e>` | Uploads a version and deploys it at 100%. |
| `wrangler versions upload` / `wrangler versions deploy` | Upload without routing traffic, then split traffic for gradual rollouts. |
| `wrangler deployments list` / `status` | Recent deployments and what serves now. |
| `wrangler rollback [version-id]` | New deployment of an older version, 100% of traffic. |
| `wrangler tail` | Live logs. |

Rollback limits: only the last 100 versions, and versions older than 30 days may be deleted. A rollback does **not** revert bindings, secrets or data, so old code can meet a newer data shape. Ship schema changes backward-compatibly (expand, migrate, contract) so the previous version still works.

## CI/CD

| Rule | Reason |
|---|---|
| Verify (format, lint, types, tests, dry-run builds) on every pull request, with no credentials | Forks and branches cannot reach secrets. |
| Deploy only from `main` (staging) or a manual run (production) | Pull requests never deploy. |
| Store `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as **environment** secrets, with required reviewers on `production` | Only the gated job can read them. |
| Scope the token to *Workers Scripts: Edit* for one account | Least privilege. |
| Run Wrangler from the lockfile (`pnpm exec wrangler`), not a third-party deploy action | One fewer thing to pin and trust. |
| Pin remaining actions to full commit SHAs | A moving tag is a supply-chain hole. |
| Probe `/health` and `/ready` after deploying | A zero exit code means the upload worked, not that the Worker does. |

## Verify a deployment

1. `wrangler deployments status` shows the intended version at 100%.
2. `curl --fail $URL/health` and `$URL/ready` (a 503 from `/ready` means a missing var or secret).
3. An authenticated route round-trips; an unauthenticated one returns 401.
4. `wrangler tail` or Workers Logs shows structured lines with request ids and no secrets.
5. For custom domains: DNS resolves, TLS is valid, the route is attached to the right environment.

## Alternatives and trade-offs

| Option | Strengths | Costs | Choose it when |
|---|---|---|---|
| Cloudflare Workers | Global edge, fast starts, rich bindings, simple pricing model | Not Node; platform limits; bindings couple you to Cloudflare | HTTP APIs, webhooks, edge logic, light backends |
| Node container (Fastify + Docker) | Full Node, any driver, any process model | You run it: scaling, patching, regions | Long-running work, native modules, existing Node apps |
| Wasmer Edge | Runs more than JS (Python, Rust, PHP) in a sandbox; see `deploy-wasmer.md` | Younger platform; JS path (WinterJS) is being superseded | You need non-JS runtimes at the edge |
| AWS Lambda / similar | Deep cloud integration | Cold starts, heavier configuration | You are already all-in on that cloud |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Env` lacks a new binding | Stale generated types | `wrangler types` |
| Binding works locally, `undefined` in staging | Non-inheritable key not repeated in `env.staging` | Declare it per environment |
| Deploy fails listing missing secrets | `secrets.required` enforced | `wrangler secret put <KEY> --env <e>` |
| `Could not resolve "node:…"` or a stub throws at runtime | Node API unsupported at that date | Use a Workers API, or confirm support; do not assume parity |
| Workers tests time out on the first test | Cold workerd start | Raise `testTimeout` for that project |
| `waitUntil() tasks did not complete` in logs | Work exceeded 30 s after the response | Queue it |
| Coverage report is empty for runtime tests | V8 cannot see inside workerd | Measure the Node project; assert behaviour in the Workers project |
| Rollback fixed the code but errors continue | Data or bindings changed | Forward-fix data; adopt expand/contract |

## Related references

- `deploy-wasmer.md` — the other edge target and how the same bundle is packaged for it.
- `mcp-servers.md` — MCP transport and deployment constraints.
- `build-release-ci.md` — CI pipeline conventions this guide's workflow follows.
- `testing.md` — coverage policy and the two-project test layout.
- `security.md` — secrets, authentication and webhook handling.
