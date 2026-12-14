# Operating a deployed app

All commands accept `--env production` and `--json`; most run from inside the project directory.

## Inspect

```bash
tako status --json                     # app state, instances (healthy/total), routes, server
tako logs --env production --days 1    # app stdout/stderr for the last day
tako logs --env production --tail      # stream
tako release list --env production     # release history
```

`status` is the source of truth for "is it running": look for `state: "running"` and a healthy
instance, not just that the deploy returned.

## Roll back

```bash
tako release list --env production
tako release rollback <release-id> --env production
```

Rollback restores **containers and configuration only**. It does **not** restore database
contents, and Tako backups never include Docker named volumes. If a release migrated a schema,
rolling back the app alone may leave the data ahead of the code.

## Scale and lifecycle

```bash
tako scale 2 --env production          # desired instances per targeted server
tako stop  --env production            # stop, keep replica counts
tako start --env production
tako delete --env production --server production/edge --yes
```

`--server` takes the selector (`production/edge`) when non-interactive, not the bare name.

## Secrets

```bash
tako secret set DATABASE_URL --env production   # prompts; no shell history
tako secret list --json                          # names + status, never values
tako secret sync --env production                # publish drafts without deploying
```

Reading `tako secret list` and a foreign app's logs are production reads — do them only when
the task calls for it.

## Deleting cleanly

Deleting appends a revocation-style teardown on the server; the route stops serving (a request
returns 404 once Caddy has no site block). Confirm the app is gone with `tako status --json`
and a `curl` before reporting the deletion complete.
