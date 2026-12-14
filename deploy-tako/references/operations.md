# Operating a deployed app

Flags differ by command — the table below notes the real ones.

## Inspect

```bash
tako status --json                     # app state, instances (healthy/total), routes (no --env flag)
tako logs --env production --days 1    # app stdout/stderr for the last day (default --days 3)
tako logs --env production --tail      # stream
tako release list --env production     # release history
```

`status` is the source of truth for "is it running": look for `state: "running"` and a healthy
instance in the right `env_name`, not just that the deploy returned.

## Roll back

```bash
tako release list --env production
tako release rollback <release-id> --env production -y
```

`-y/--yes` skips the confirmation prompt (required non-interactively). Rollback restores
**containers and configuration only**. It does **not** restore database contents, and Tako
backups never include Docker named volumes. If a release migrated a schema, rolling back the
app alone may leave the data ahead of the code.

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
tako secret set DATABASE_URL --env production   # prompts; --ci reads the value from stdin
tako secret list --json                          # names + status, never values (no --env flag)
tako secret sync --env production                # publish drafts without deploying
```

For plain images (`sdk = false`), a secret is only delivered as a container environment
variable if it is listed in `container_options.secret_env`. SDK containers read secrets
through the bootstrap envelope.

Reading `tako secret list` and a foreign app's logs are production reads — do them only when
the task calls for it.

## Deleting cleanly

`tako delete` drains/stops the app on the server and removes its runtime state, its database
and KV bindings, and its server-side app data tree. Confirm the app is gone with
`tako status --json` and a `curl` (an undeployed route returns 404).
