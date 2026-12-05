# Secrets and configuration workflow

## Command reference

All commands accept `--app <id|owner/name>` or `--app-dir <path>`; otherwise they read the
`app.yaml` in the current directory. Run them from the app directory unless you pass `--app`.

```bash
wasmer app secret create [name] [value]
wasmer app secret create --from-file <dotenv>
wasmer app secret list
wasmer app secret reveal [name]          # or --all
wasmer app secret update [name] [value]
wasmer app secret update --from-file <dotenv>
wasmer app secret export [-o file] [-f env|json|yaml]     # default: dotenv to stdout
wasmer app secret import --from-file <dotenv> [--update-existing] [--redeploy] [-f env|json|yaml]
wasmer app secret delete [name]          # --force, --all, --from-file
```

`export` defaults to `-f env` (dotenv on stdout) and accepts `-o/--output <file>`; use
`-f json` when you need `[{"name": …, "value": …}]` for a script. `import` accepts
`--update-existing` (overwrite rather than fail) and `--redeploy` (deploy immediately after
importing — the one-command way to make new secrets live).

`list` shows names and "last updated" ages only, intentionally. Values are never in the list.

## A sane promotion workflow

```bash
# 1. Local secrets live in an uncommitted dotenv
cat .env.local

# 2. Push them to the dev app (and deploy in the same step)
wasmer app secret import --from-file .env.local --app my-app-dev --redeploy

# 3. Verify without printing values
curl -s https://my-app-dev.wasmer.app/healthz | jq '{db, secret_present}'

# 4. Copy dev -> prod without ever reading the values
wasmer app secret export --app my-app-dev -o /tmp/dev.env
wasmer app secret import --from-file /tmp/dev.env --app my-app-prod --update-existing --redeploy
shred -u /tmp/dev.env
```

## Propagation checklist

After changing any secret:

- [ ] `wasmer app secret list` shows the new name/age
- [ ] The app has been deployed since the change (`--redeploy` on import, or a manual deploy)
- [ ] An app endpoint confirms the value is present (boolean, not the value)
- [ ] Any external system that also holds the value (Stripe, GitHub webhooks, OAuth provider)
      has been updated in the right order

## Failure modes seen in practice

| Symptom | Cause | Fix |
| - | - | - |
| `error: No app id given. Provide one using the --app flag.` | secret command run from a directory whose app has never been deployed | deploy once, or pass `--app owner/name` |
| `error: No value found for secret with name 'X'` on `export` | one secret has no readable value | `wasmer app secret reveal X`, then `update` it; or `delete` it |
| New secret invisible at runtime | no redeploy since creating it | `wasmer deploy`, or `import --redeploy` |
| `--env-file` value ignored | an app secret of the same name exists | the secret wins; use `secret update` |
| Value visible in `wasmer app get` | it was put in `env:` | move it to a secret |

An empty-string secret is legal (`create FOO ""`) and exports as `FOO=""`; it is the missing-value
case above, not the empty one, that breaks `export`.

## Common mistakes

| Mistake | Consequence |
| - | - |
| Putting a token in `env:` | World-readable via `wasmer app get`, and in git |
| Changing a secret without redeploying | The app keeps the old value; you debug a ghost |
| `wasmer app secret export` into a committed file | Credential leak |
| Relying on `--env-file` to override a secret | The existing secret wins |
| Leaving a boolean unquoted in `env:` | YAML coerces `true` to a boolean; quote it |
