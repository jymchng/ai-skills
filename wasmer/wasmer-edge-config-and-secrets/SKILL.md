---
name: wasmer-edge-config-and-secrets
description: "Manage configuration for a Wasmer Edge app — plain environment variables in app.yaml, secret environment variables via the CLI, dotenv files, CLI args, and the runtime variables Wasmer injects. Use when an app deployed to Wasmer needs an API key, a token, a signing secret, a connection string, or any configuration value; when asked to create, list, reveal, update, import, export or delete Wasmer app secrets; or when the deployed app is not seeing an env var. Covers `wasmer app secret` subcommands, `--env-file`, secret propagation (it requires a redeploy), and the full set of platform-injected variables. For the managed database's DB_* variables read `wasmer-edge-databases`; for the deploy flow read `wasmer-edge-deploy`."
license: MIT
---

# Environment variables and secrets on Wasmer Edge

There are three ways a value reaches a running app, and choosing the wrong one leaks or
breaks things:

| Mechanism | Where defined | Survives redeploy | Visible in `wasmer app get` | Use for |
| - | - | - | - | - |
| `env:` in `app.yaml` | spec file, in git | yes | **yes, in plaintext** | Non-secret config: `LOG_LEVEL`, `FEATURE_X=true` |
| App secrets | CLI/dashboard, per app | yes | no | Keys, tokens, passwords |
| `--env-file` at deploy | local dotenv | deploy only | no | Per-environment overrides in CI |
| Platform-injected | runtime | n/a | no | `DB_*`, `PORT`, `WASMER_APP_URL`, `HOME`, `PYTHONPATH` |

**Rule: anything you would not commit belongs in a secret, not `env:`.** `env:` values are
readable by anyone who can read the app config (`wasmer app get`) or the repo.

## Plain environment variables

```yaml
kind: wasmer.io/App.v0
owner: <you>
name: my-app
package: .
env:
  LOG_LEVEL: info
  FEATURE_CHECKOUT: "true"      # quote booleans/numbers — YAML will otherwise coerce them
cli_args:
  - --verbose
```

Deploy as usual. These are part of the app version: changing them means a new deploy.

## Secrets

Secrets are managed out-of-band and attached to the app, not the version. Run the secret
commands **in the directory containing `app.yaml`**, or point at the app with `--app <id|owner/name>`
or `--app-dir <path>`.

```bash
# create one or many
wasmer app secret create STRIPE_API_KEY "sk_live_…"
wasmer app secret create --from-file .env.production

# inspect (names + age only; values stay hidden)
wasmer app secret list

# reveal
wasmer app secret reveal STRIPE_API_KEY
wasmer app secret reveal --all

# change and remove
wasmer app secret update STRIPE_API_KEY "sk_live_new…"
wasmer app secret update --from-file .env.production
wasmer app secret delete OLD_KEY         # prompts; --force to skip, --all to bulk
```

Export/import are the pair that moves secrets between apps or environments:

```bash
wasmer app secret export --app my-app-dev -o /tmp/dev.env        # dotenv; -f json|yaml also work
wasmer app secret import --from-file /tmp/dev.env \
  --app my-app-prod --update-existing --redeploy                 # import + deploy in one step
```

`--update-existing` overwrites instead of failing on an existing name; `--redeploy` runs the
deploy for you, which is the only way new secrets reach running instances.

Secret commands need an **existing app**. Before the first deploy they fail with
`error: No app id given. Provide one using the --app flag.` — deploy once, then create secrets,
then deploy again. `export` fails with `error: No value found for secret with name 'X'` if any
secret has no stored value; `reveal` it and `update` it, or `delete` it.

### Secrets require a redeploy

Creating or updating a secret does not change the variables in running instances. The CLI says
so explicitly (`Info: In order for secrets to appear in your app, re-deploy it.`) and it is
true in practice. After any secret change run:

```bash
wasmer deploy --build-remote --non-interactive
```

Then verify by reading the value from an endpoint — do not assume it landed.

Because `wasmer app secret list` shows the database's `DB_*` variables alongside your secrets,
the simplest confirmation that secrets are wired up is an endpoint that reports a boolean for
each expected key, never the value itself.

## `--env-file`

For values that differ per environment and shouldn't live in the spec file:

```bash
# .env.production
FEATURE_FLAGS=checkout,search
SENTRY_ENV=production
```

```bash
wasmer deploy --build-remote --non-interactive --env-file .env.production
```

Note: in testing, values from `--env-file` did **not** override an existing app secret of the
same name — the secret won. Treat `--env-file` as a way to add non-secret config, and use
`wasmer app secret update` when you need to change a secret's value.

## Platform-injected variables

You can rely on these being present without declaring them:

| Variable | Meaning |
| - | - |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD` | Managed database (only if `capabilities.database`) |
| `PORT` | Port the edge proxy forwards to; the preset start commands use it |
| `WASMER_APP_URL` | Public URL of the app |
| `WASMER_GRAPHQL_URL` | Registry GraphQL endpoint |
| `HOME`, `PYTHONPATH` | Runtime defaults from the runtime package |

Apps can also be told their own public URL without a secret by reading `WASMER_APP_URL` — useful
for generating absolute links or OAuth redirect URLs, though those values still need to be
registered with the provider.

## Operational rules

- Do not print secrets. Endpoints should return `{"has_stripe_key": true}`, not the key.
- Do not put secrets in `app.yaml`, `README`, commit messages, or build logs. Secret names are
  fine; values are not.
- Rotating a secret that a third party also holds (webhook signing, OAuth client secret) means
  a redeploy **and** an update on the other side — sequence it so there is no window of failure.
- `wasmer app secret export` writes plaintext dotenv. Pipe it straight into your local
  environment or a secret manager; never into a file that gets committed.

## References

- [references/secrets-workflow.md](references/secrets-workflow.md) — full command reference,
  a promotion workflow (dev → prod) that never prints a value, the failure modes, and the
  propagation checklist.
