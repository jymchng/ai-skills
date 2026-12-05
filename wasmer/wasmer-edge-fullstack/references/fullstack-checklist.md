# Full-stack checklist

## Which skill owns which field

| Requirement | `app.yaml` field | Skill |
| - | - | - |
| App identity | `kind`, `owner`, `name`, `package` | `wasmer-edge-deploy` |
| Region | `locality.regions` | `wasmer-edge-deploy` |
| Postgres / MySQL | `capabilities.database.engine` | `wasmer-edge-databases` |
| Persistent disk | `volumes[].name`, `volumes[].mount` | `wasmer-edge-volumes-and-s3` |
| S3 keys | `wasmer app volume enable-s3` + `credentials` | `wasmer-edge-volumes-and-s3` |
| Non-secret config | `env:` | `wasmer-edge-config-and-secrets` |
| Secrets | `wasmer app secret …` | `wasmer-edge-config-and-secrets` |
| Scheduled / deploy hooks | `jobs[]` | `wasmer-edge-jobs-and-observability` |
| Edge response cache | `capabilities.cdn_cache.enabled` | `wasmer-edge-jobs-and-observability` |
| Logs, versions, rollback | CLI only | `wasmer-edge-jobs-and-observability` |

## Capability matrix verified on this machine

| Capability | Python/Flask preset | Node/Express preset | Notes |
| - | - | - | - |
| Remote autobuild | yes | yes | `--build-remote` required for `package: .` |
| Managed Postgres | yes (`pg8000`) | yes (`pg`) | `fr-roub1`, one DB per app |
| Volume at `/data` | yes | yes | survives redeploys |
| Volume over S3 | yes | yes | `enable-s3`, boto3 needs checksum flags |
| Secrets via CLI | yes | yes | redeploy required |
| Post-deployment `fetch` job | yes | yes | verified `Success`, `status_code=200` |
| Scheduled cron job | plan-gated | plan-gated | job is created but never fires here |
| CDN cache | yes | yes | `capabilities.cdn_cache.enabled` |
| Health checks | avoid | avoid | `!http` tag breaks config reads |

## Order of operations

1. Write the source so that nothing at import time needs the database (init lazily, per request
   or in a guarded `try`). A first boot that races database provisioning must not crash the app.
2. Write `app.yaml` with `locality.regions: [fr-roub1]` before the first deploy — changing the
   region later means a new app.
3. `wasmer deploy --build-remote --non-interactive` → note the `Live:` URL.
4. `wasmer app secret create …`, then redeploy.
5. `wasmer app volume enable-s3 <app>` and fetch credentials.
6. Run the five proofs in the skill body.

## Pre-handoff checklist

- [ ] `curl -sS $BASE/healthz` returns `200` with `db: true`
- [ ] a `POST` that writes both the database and the volume returns `201`
- [ ] a `GET` shows both the row and the file
- [ ] redeploy, then the `GET` shows the same row and file
- [ ] an object uploaded through S3 appears in the app's directory listing
- [ ] `wasmer cron invocations health-after-deploy` shows `Success`
- [ ] `wasmer app logs <app> --max 50` has no traceback since the last deploy
- [ ] no secret value appears in `app.yaml`, the repo, or any response body
- [ ] `wasmer app get <app>` shows the version you expect as `active_version`

## Things that are deliberately *not* in this stack

- **Sessions in memory.** Instances autoscale and restart; keep session state in the database.
- **SQLite on the volume.** RWX semantics make it unsafe; use the managed database.
- **Local file writes outside the mount.** `/tmp` and the app directory are per-instance and
  disappear on restart.
- **`DATABASE_URL`.** It does not exist; assemble it from `DB_*` if a library demands one.
- **Health checks.** They are config-breaking on this CLI version; a post-deployment fetch job
  covers the same need.
