---
name: wasmer-edge-jobs-and-observability
description: "Schedule background work on Wasmer Edge and observe a deployed app: cron jobs, interval jobs, pre-/post-deployment hooks, HTTP health checks, log retrieval, CDN cache, app versions, rollbacks and deployment history, using the `wasmer` CLI. Use when an app deployed to Wasmer needs a periodic task, a nightly cleanup, a warm-up request after each deploy, a database migration before a release, a health check, or when asked to read an app's logs, debug why a Wasmer app is failing in production, roll back to a previous version, purge a CDN cache, or check whether a cron job actually ran. For the deploy flow itself read `wasmer-edge-deploy`; for the database the jobs touch read `wasmer-edge-databases`."
license: MIT
---

# Jobs, health checks and observability on Wasmer Edge

Everything here is declared in `app.yaml` (jobs, health checks, CDN cache) or read from the CLI
(logs, versions, deployments). Jobs and health checks are part of the app version, so changing
them means a new deploy.

## Cron and interval jobs

```yaml
kind: wasmer.io/App.v0
owner: <you>
name: my-app
package: .
jobs:
  - name: nightly-cleanup
    trigger: '0 3 * * *'          # five-field cron, UTC
    retries: 2                    # default 0
    timeout: 10m                  # default 180s
    max_schedule_drift: 5m        # skip a run that starts later than this; default 180s
    action:
      fetch:
        path: /internal/cleanup
        method: POST
        timeout: 10s
        headers:
          - name: User-Agent
            value: Wasmer-CronJob
        expect:
          status_codes: [200, 204]
```

`trigger` accepts three shapes:

| Trigger | Meaning |
| - | - |
| `'*/15 * * * *'` | Five-field cron expression. Quote it — an unquoted `*` is a YAML alias. |
| `15m`, `1h`, `1h30m`, `2d` | Fixed interval. Units `s`, `m`, `h`, `d`. |
| `pre-deployment` / `post-deployment` | Runs once during a deploy, not on a schedule. |

Two kinds of `action`, exactly one per job:

```yaml
    action:
      execute:                      # run a command in the package
        command: bash
        package: wasmer/bash        # optional override
        cli_args: ["-lc", "date -u && echo heartbeat"]
        env:
          LOG_LEVEL: DEBUG
```

```yaml
    action:
      fetch:
        path: /wp-cron.php
        method: GET                 # default GET
        body: ''                    # optional request body
        expect:
          status_codes: [200]
          body_includes: ok         # optional
          body_regex: '"ok":\s*true' # optional
```

Notes that come from real deployments:

- `retries`, `timeout`, `max_schedule_drift` sit **next to** `trigger`, not inside `action`.
  Putting them inside `action.fetch` silently does nothing.
- The minimum interval is 1 minute; schedules need not be uniform (`0 9 * * MON-FRI` is fine).
- A `fetch` job calls the app **through the edge**, so it counts as a real request and shows up
  in the app's logs and request metrics. Use it for cache warming and self-checks.
- Prefer `fetch` for anything that can be an HTTP endpoint on the app: it gets the app's own
  env, database and volume, whereas `execute` re-runs the package command and is quicker to
  misfire across presets (a Python preset's `execute.command` is not a shell).
- Deployment triggers run once per deploy and are the right place for migrations and warm-ups.

### Reading job state

These commands take **no app argument**. Run them in the directory whose `app.yaml` names the
app (or pass `--app`/`--app-dir` on the subcommand where supported):

```bash
wasmer cron list                                   # name, kind, schedule, enabled, target, id
wasmer cron list -f json
wasmer cron get <job-id|job-name> -f json          # timeout, retries, drift, target detail
wasmer cron invocations <job-id|job-name>          # status, scheduled/finished, duration, retries
wasmer cron invocations <job-id|job-name> -f json  # + result.request_id, error_summary
wasmer cron logs <invocation-id>                   # output of an `execute` invocation
wasmer cron enable  <job-id|job-name>
wasmer cron disable <job-id|job-name>
```

`cron logs` is empty for `fetch` jobs — use `wasmer app logs --request-id <request_id>` with
the id from `cron invocations -f json` instead, which is why the JSON form matters.

### Cron is plan-gated

`wasmer cron enable` on a plan without cron jobs fails with:

```
error: GraphQL query failed
╰─▶ 1: GraphQL API failure: Your plan does not include cron jobs.
```

The job is still created and listed by `wasmer cron list` (and `post-deployment` /
`pre-deployment` hooks still run), but a scheduled trigger never fires — `cron invocations`
stays empty forever. **Verify a scheduled job with `cron invocations` after its first due
time before claiming it works**, and report the plan limitation rather than debugging the
schedule.

## Health checks

```yaml
health_checks:
  - !http                      # the YAML tag is REQUIRED — see below
    method: get
    path: /
    interval: 30s
    timeout: 10s
    unhealthy_threshold: 2
    healthy_threshold: 1
    expected_status_codes: [200]
    expected_body_includes: ok        # optional
    expected_body_regex: '.*ok.*'     # optional
```

Semantics: after `unhealthy_threshold` consecutive failures Edge restarts the instance and keeps
restarting until `healthy_threshold` consecutive successes.

**The `!http` tag is a trap on this CLI version.** Without the tag the deploy is rejected with
`invalid type: map, expected a Value::Tagged enum`. With the tag the config deploys and the app
serves traffic normally — but every later read that deserializes the app config fails:

```
error: could not parse app config from backend app version
│   1: could not deserialize app config
╰─▶ 2: invalid type: map, expected a Value::Tagged enum
```

That breaks `wasmer app get`, any command that resolves the app from `app.yaml`, and later
`wasmer deploy`s from that directory (recover by removing the block and redeploying). Practical
rule: **do not add health checks** unless a restarter is genuinely needed. An app you can curl
plus a `fetch` `post-deployment` job gives you the same signal without the parsing bug. If you
do add one, add it last, and keep a copy of `app.yaml` without the block.

## Logs

```bash
wasmer app logs                        # last 10 minutes, stdout+stderr, app from ./app.yaml
wasmer app logs <app> --max 200        # cap lines (default 1000)
wasmer app logs <app> --from 30m --until 0m
wasmer app logs <app> --from 2026-01-01 --until 2026-01-01T10:00:00
wasmer app logs <app> --streams stderr          # or stdout
wasmer app logs <app> --request-id <uuid>       # one request's lines
wasmer app logs <app> --instance-id <uuid>      # one instance
wasmer app logs <app> --watch                   # follow
wasmer app logs <app> -f json                   # [{message,timestamp,stream,instance_id}]
```

- `--from`/`--until` take RFC 3339, RFC 2822, a plain date, a unix timestamp, or a relative
  duration (`10m`, `1h`, `1d1h30s`). `--from` defaults to 10 minutes ago.
- **WCGI apps capture only stderr** (`stdout` is the HTTP response body). A Python/Flask preset,
  a Next.js preset or any proxy-mode app is captured on both streams. If a log line you expected
  is missing, dump the stream you're not reading: `--streams stdout`.
- Python preset apps log uvicorn access lines to **stdout**, startup/tracebacks to **stderr** —
  check both before concluding a request never arrived.
- ANSI colour codes are included verbatim in `-f json`. Strip them before parsing.
- Log retention is short and billing-tier dependent. Fetch the logs you need to keep; do not
  plan on reading yesterday's crash tomorrow.

## CDN cache

```yaml
capabilities:
  cdn_cache:
    enabled: true
```

```bash
wasmer app cdn status [<app>]     # enabled, last purge, cached requests/egress
wasmer app cdn enable  [<app>]
wasmer app cdn disable [<app>]
wasmer app cdn purge   [<app>]
wasmer app purge-cache [<app>]    # older alias
```

Only `GET`/`HEAD` are cached; a response is stored only if it carries `Cache-Control` or
`Expires`, has a `Content-Length`, has no `Set-Cookie`, and is not `5xx`. Requests with
`Authorization` or `Cookie` always bypass the cache. Cache entries are scoped to the app
version, so a redeploy already invalidates everything.

## Versions, rollbacks and deploy history

```bash
wasmer app version list [<app>]            # v1, v2, … with dav_… ids
wasmer app version activate <dav_id>       # roll back / roll forward
wasmer app deployment list [<app>]         # every deploy attempt, id, trigger, version
wasmer app get [<app>] -f yaml             # full record incl. active_version.yaml_config
wasmer app info [<app>]
```

`version activate` takes **no app argument** — run it in the app's directory. Rollback is a
pointer move, not a rebuild: the version's package is unchanged, so a rollback also rolls back
any migration baked into a pre-deployment job. Reversing a schema migration is on you.

## Debugging order that actually converges

1. `curl -sS -o /dev/null -w '%{http_code}\n' <live-url>` — is it up at all?
2. `wasmer app info` — did the URL change, is the right version active?
3. `wasmer app logs --max 200 -f json` — real traceback, not the branded error page.
4. `wasmer app logs --streams stdout -f json` — the stream you probably skipped.
5. `wasmer app version list` + `wasmer app deployment list` — did the deploy you think ran
   actually become the active version?
6. `wasmer app version activate <previous-dav>` — stop the bleeding, then fix forward.

## Gotchas verified on this machine

- `wasmer app region list` hangs here. Use the region table in
  `wasmer-edge-deploy/references/app-yaml-reference.md`.
- `wasmer cron list` and `wasmer cron invocations` resolve the app from the **current
  directory's `app.yaml`**; from anywhere else they fail or hit the wrong app.
- A `*/1 * * * *` job can be created, listed as `enabled: true`, and still never fire on a plan
  without cron. `cron invocations` is the only proof.
- `wasmer app logs` with no `[APP]` and no `app.yaml` in cwd errors instead of listing apps.
- `wasmer deploy` rewrites `app.yaml` (adds `app_id`, `annotations`). Expect a diff after every
  deploy, and do not treat it as local corruption.

## References

- [references/observability-recipes.md](references/observability-recipes.md) — copy-paste job
  definitions per use case (migration, warm-up, heartbeat, retention sweep), log parsing
  snippets, and an incident checklist.
