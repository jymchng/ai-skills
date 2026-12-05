# Observability and job recipes

## Jobs by use case

### Migrate before a release

```yaml
jobs:
  - name: migrate
    trigger: pre-deployment
    timeout: 5m
    retries: 1
    action:
      fetch:
        path: /internal/migrate
        method: POST
        timeout: 60s
        expect:
          status_codes: [200]
```

Guard the endpoint so it is not publicly callable without intent:

```python
@app.route("/internal/migrate", methods=["POST"])
def migrate():
    if request.headers.get("X-Migrate-Token") != os.environ.get("MIGRATE_TOKEN"):
        return "forbidden", 403
    apply_migrations()          # idempotent
    return {"ok": True}
```

Create the token as a secret (`wasmer app secret create MIGRATE_TOKEN …`) and add
`headers: [{name: X-Migrate-Token, value: …}]` to the job — but note the secret's value is not
interpolated into `app.yaml`, so either pass it literally in a non-production app or make the
job an `execute` of a command that reads the env. Keeping migrations idempotent and
token-guarded is simpler than either workaround.

A pre-deployment job runs against the **old** version's instances. If it fails, the deploy fails
and the old version keeps serving — which is the behaviour you want.

### Warm the cache after a deploy

```yaml
jobs:
  - name: warm
    trigger: post-deployment
    timeout: 2m
    action:
      fetch:
        path: /
        timeout: 30s
```

Pair it with `capabilities.cdn_cache.enabled: true` and a `Cache-Control` header from the app.

### Heartbeat / external ping

`fetch` is relative to the app itself. To ping something else, use `execute`:

```yaml
  - name: heartbeat
    trigger: '*/10 * * * *'
    retries: 2
    action:
      execute:
        package: wasmer/curl
        command: curl
        cli_args: ["-fsS", "https://hc-ping.com/<uuid>"]
```

### Nightly cleanup of a volume

```yaml
  - name: prune-uploads
    trigger: '0 3 * * *'
    timeout: 10m
    action:
      fetch:
        path: /internal/prune
        method: POST
        expect:
          status_codes: [200]
```

```python
@app.route("/internal/prune", methods=["POST"])
def prune():
    cutoff = time.time() - 30 * 86400
    removed = 0
    for name in os.listdir("/data/uploads"):
        p = os.path.join("/data/uploads", name)
        if os.path.getmtime(p) < cutoff:
            os.remove(p); removed += 1
    return {"removed": removed}
```

### Interval instead of cron

Same as above with `trigger: 6h`. Use intervals when the exact wall-clock time does not matter;
cron when it does (billing cutoffs, business hours).

## Verifying a job actually ran

```bash
wasmer cron list -f json | jq -r '.[] | [.name, .schedule, .enabled] | @tsv'
wasmer cron invocations <job> -f json | jq -r '.[] | [.status, .scheduled_at, .duration_ms] | @tsv'
```

Empty output after the first due time, on a job `enabled: true`, means either the plan lacks
cron jobs (`wasmer cron enable` will say so) or the trigger was rejected — not that the job
"hasn't fired yet". `post-deployment` invocations appear within seconds of every deploy and are
the fastest way to confirm the mechanism itself works.

Getting the request id of a fetch invocation, then the app logs for it:

```bash
RID=$(wasmer cron invocations warm -f json | jq -r '.[0].result.FetchCronJobInvocationResult.request_id')
wasmer app logs --request-id "$RID" --from 1h
```

## Log parsing

```bash
# errors only, ANSI stripped, one line each
wasmer app logs <app> --max 1000 -f json \
  | jq -r '.[] | [.stream, (.message | gsub("\u001b\\[[0-9;]*m";""))] | @tsv' \
  | grep -iE 'error|traceback|exception|refused'

# request rate over the last hour
wasmer app logs <app> --from 1h --streams stdout --max 1000 -f json \
  | jq -r '.[].message' | grep -c 'HTTP/1.1'

# slowest or failing endpoints from an access-log format of your own choosing
wasmer app logs <app> --from 1h --streams stdout -f json \
  | jq -r '.[].message' | grep -oE '"(GET|POST) [^ ]+ HTTP/1.1" [0-9]{3}' | sort | uniq -c | sort -rn
```

`timestamp` in `-f json` is a float in **nanoseconds** since epoch, not seconds — divide by 1e9
before feeding it to a date formatter.

## Incident checklist

1. `curl -sS -o /dev/null -w '%{http_code} %{time_total}\n' https://<app>.wasmer.app/`
   — 400 `Unknown hostname` right after creation is DNS lag; retry for a minute.
2. `wasmer app info` — confirm the URL and active version.
3. `wasmer app logs --max 200 -f json` then `--streams stdout` — find the exception.
4. Check `DB_*` presence: an endpoint returning booleans is faster than guessing.
5. `wasmer app deployment list` — did the version you expected actually roll out?
6. `wasmer app version activate <previous-dav_id>` from the app directory to roll back.
7. Only after the app is stable: fix forward, redeploy, re-run the checklist.

## What not to instrument

- Health checks on this CLI version (breaks config reads — see the skill body).
- `print()` to stdout in a WCGI app: it corrupts the HTTP response. Use stderr or a logger.
- Log lines containing secrets or full request bodies: log retention and access are not under
  your control at the tier this machine is on.
