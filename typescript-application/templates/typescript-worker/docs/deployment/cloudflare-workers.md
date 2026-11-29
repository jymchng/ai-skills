# Deploying to Cloudflare Workers

How this template ships to Cloudflare, and what to check before and after. The general
guidance behind it lives in the skill's `references/deploy-cloudflare-workers.md`; this file is
the project-specific part. Verified against Wrangler 4.169.0 on 2026-11-29.

## Runtime compatibility of this template

| Concern                                     | Status                                                                                                                                                                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node-only APIs in `src/`                    | None. Uses `Request`/`Response`, `crypto.subtle`, `crypto.randomUUID` and `console`, all native to Workers.                                                                                                    |
| `nodejs_compat`                             | Not needed. For `compatibility_date` 2026-08-04 and later Workers enable it by default; `compatibility_flags` is empty on purpose.                                                                             |
| Native add-ons, child processes, filesystem | Not used. They do not exist in Workers.                                                                                                                                                                        |
| State                                       | `createMemoryNoteStore` keeps notes in one isolate's memory. Isolates are created and evicted by the platform and are never shared, so **this store is a demo**. Swap it before storing anything real (below). |
| Bundle                                      | About 857 KiB (142 KiB gzip), mostly `zod`. Far below the Worker size limit; use `zod/mini` if cold-start size ever matters.                                                                                   |

## Prerequisites

- A Cloudflare account and an API token scoped to _Workers Scripts: Edit_ (CI), or
  `pnpm exec wrangler login` locally.
- Wrangler comes from `devDependencies` and is pinned by the lockfile; do not use a global one.

## Configuration

`wrangler.jsonc` is the source of truth. Points worth knowing:

- `compatibility_date` is a decision: bump it deliberately, run `pnpm test:coverage`, then
  deploy. Runtime types are generated for that exact date.
- `vars`, `secrets` and every binding are **not inherited** by `env.staging` /
  `env.production`; each environment repeats what it needs.
- `secrets.required` lists names only. Local values come from `.dev.vars`; remote values from
  `wrangler secret put`. When the list is present, `wrangler deploy` fails if a required secret is
  missing on the target Worker.
- Environments deploy as separate Workers: `typescript-worker-staging`,
  `typescript-worker-production`.

## Types

```bash
pnpm types          # wrangler types -> worker-configuration.d.ts (git-ignored)
```

Regenerate after any change to `wrangler.jsonc`. `pnpm lint` and `pnpm typecheck` do it first.
Never edit the generated file; put custom types in `src/`.

## Local development and tests

```bash
cp .dev.vars.example .dev.vars        # then set API_TOKEN
pnpm dev                              # wrangler dev, http://127.0.0.1:8787
pnpm test                             # Node unit tests + tests inside the Workers runtime
pnpm test:coverage                    # same, with the 81% gate
```

The `workers` Vitest project runs the real Worker in workerd, so it catches a Node-only API that
the Node project cannot. Its first request takes several seconds (runtime start-up); the
project's 30 s timeout is deliberate.

## Secrets

```bash
pnpm exec wrangler secret put API_TOKEN --env staging
pnpm exec wrangler secret put API_TOKEN --env production
```

Use a different value per environment. Never put a secret in `vars`; `vars` is plain text in the
config file.

## Replacing the in-memory store

Implement the four `NoteStore` methods against a binding, declare the binding **in every
environment**, run `pnpm types`, and choose the store in `src/index.ts` from `env`:

```jsonc
// KV: eventually consistent, good for read-heavy lookups
"kv_namespaces": [{ "binding": "NOTES", "id": "<namespace-id>" }]
// D1: SQLite at the edge, good for relational data
"d1_databases": [{ "binding": "DB", "database_name": "notes", "database_id": "<database-id>" }]
// Hyperdrive: pooled access to an existing PostgreSQL
"hyperdrive": [{ "binding": "HYPERDRIVE", "id": "<hyperdrive-id>" }]
```

Do not move an existing PostgreSQL application to D1 just to deploy it here; use Hyperdrive and a
Workers-compatible driver, and test against the deployed Worker.

## Deploy

```bash
pnpm build                  # wrangler deploy --dry-run --env production (no network, no upload)
pnpm deploy:staging         # wrangler deploy --env staging
pnpm deploy:production      # wrangler deploy --env production
```

CI (`.github/workflows/ci.yml`) verifies every push and pull request, deploys `main` to staging,
and deploys production only from a manual run that waits on the `production` environment's
required reviewers. Pull requests never receive Cloudflare credentials.

## Verify a deployment

An exit code of 0 means the upload worked, not that the Worker does. Check:

```bash
curl --fail "$BASE_URL/health"
curl --fail "$BASE_URL/ready"            # 503 means a required var or secret is missing
pnpm exec wrangler tail --env staging    # live structured logs
```

Also confirm in the dashboard (or `pnpm exec wrangler deployments list --env staging`) that the
intended version is at 100% of traffic.

## Rollback

```bash
pnpm exec wrangler deployments list --env production
pnpm exec wrangler rollback <version-id> --env production
```

A rollback creates a new deployment of an older code version. It does **not** revert bindings,
secrets or data: a store migration that the old code cannot read stays applied. Ship schema
changes so the previous version still works, then remove the old shape in a later release.

## Troubleshooting

| Symptom                                 | Cause                                           | Fix                                                                                         |
| --------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `/ready` returns 503                    | `API_TOKEN` shorter than 16 characters or unset | `wrangler secret put API_TOKEN --env <env>`; the response never names the key, the log does |
| `Env` has no property for a new binding | Types are stale                                 | `pnpm types`                                                                                |
| Binding is `undefined` in staging only  | Bindings are not inherited by environments      | Declare it under `env.staging`                                                              |
| First Workers test times out            | Cold runtime start                              | Keep the project's 30 s `testTimeout`                                                       |
| Notes vanish between requests           | In-memory store, different isolate              | Replace the store                                                                           |
| Deploy fails on missing secrets         | `secrets.required` is enforced                  | Set every listed secret on that environment                                                 |
