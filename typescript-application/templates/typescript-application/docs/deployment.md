# Deployment

The service ships as a container image built from the `Dockerfile`. It is stateless: all
state is in PostgreSQL, so any number of replicas can run behind a load balancer.

## The image

Multi-stage: `deps` (all dependencies) -> `build` (`pnpm build`) -> `prod-deps` (production
dependencies only) -> `runtime`. The runtime stage has no pnpm, compiler or dev dependencies,
runs as the unprivileged `node` user, exposes port 3000, and starts with
`node --enable-source-maps dist/index.js` as PID 1 so it receives SIGTERM directly.

```bash
docker build -t typescript-application:local .
docker run --rm -p 3000:3000 \
  -e DATABASE_URL=postgres://app:secret@db-host:5432/app \
  typescript-application:local
```

`NODE_VERSION` (a build argument, default `26`) and `.node-version` must name the same
major; CI reads `.node-version`.

## Configuration

Environment variables only (see `.env.example`); there is no config file in the image.
`DATABASE_URL` is required and the process exits at startup if anything is invalid. Supply
secrets through your platform's secret store, not through the image or the repository.

| Variable                                 | Notes                                                                                                                |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                           | Required. Use TLS parameters your provider requires (`?sslmode=require` is understood by postgres.js)                |
| `PORT`, `HOST`                           | Default `3000` and `0.0.0.0`                                                                                         |
| `LOG_LEVEL`                              | `info` in production                                                                                                 |
| `DATABASE_POOL_MAX`                      | Per replica. Total connections = replicas x this; stay under the server's `max_connections` or put a pooler in front |
| `REQUEST_TIMEOUT_MS`, `BODY_LIMIT_BYTES` | Request deadline and size limit                                                                                      |
| `SHUTDOWN_TIMEOUT_MS`                    | Upper bound for draining on SIGTERM; keep it below the orchestrator's kill timeout                                   |
| `TRUST_PROXY`                            | `true` only behind a proxy you control                                                                               |
| `OPENAPI_ENABLED`                        | `false` to stop serving `/openapi.json` publicly                                                                     |

## Migrations

Run migrations as a separate step before the new version takes traffic, once per release,
not from every replica:

```bash
docker run --rm -e DATABASE_URL=... typescript-application:local node dist/migrate.js
```

Exit code 0 means applied (or nothing to do). The migrator takes no cluster-wide lock, so do
not run two at once. Because the previous release keeps serving while migrations run,
migrations must be backward compatible: add before you switch, remove in a later release.
`docker compose --profile app up --build` runs the same sequence locally (db -> migrate -> app).

## Health, readiness and shutdown

- Liveness: `GET /health` (process only). The image's `HEALTHCHECK` uses it.
- Readiness: `GET /ready` (checks the database). Use it for load-balancer registration and
  rollout gating; it returns 503 when the database is unreachable.
- On SIGTERM the server stops accepting connections, finishes in-flight requests, closes
  the pool and exits 0; a stuck shutdown is forced to exit 1 after `SHUTDOWN_TIMEOUT_MS`.
  Set the orchestrator's termination grace period above that value.

## Runtime requirements

Memory and CPU depend on traffic and payload sizes: measure with a load test against your own
endpoints (for example `autocannon` or `k6`) before choosing limits. The service needs no
writable filesystem, so the container can run with a read-only root filesystem.

## Release process

1. Update `version` in `package.json` and add a `## [x.y.z]` entry to `CHANGELOG.md`.
2. Merge to `main`; CI must be green.
3. `git tag vX.Y.Z && git push origin vX.Y.Z`. The Release workflow re-verifies, checks that
   the tag matches `package.json` and the changelog, pushes
   `ghcr.io/<owner>/<repo>:X.Y.Z` and `:X.Y`, and creates the GitHub release.
4. Deploy that image tag, running migrations first.

## Rollback

Redeploy the previous image tag. Code rollback does not undo migrations: if the new release
applied one, the previous code must still work with the new schema, which is why migrations
are written backward compatible. A migration that cannot be made compatible needs its own
reversal migration, written and tested before the release.

## Reverse proxy and scaling

Terminate TLS at the proxy or load balancer and set `TRUST_PROXY=true` so client addresses
and the protocol are read from forwarded headers. Scale out by adding replicas; scale the
database connection budget with them.
