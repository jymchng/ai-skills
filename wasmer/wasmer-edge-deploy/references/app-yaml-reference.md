# `app.yaml` and Wasmer Edge reference

Gathered from the live CLI (wasmer 7.5.0) and wasmer.io docs; everything here was exercised
on this machine unless marked otherwise.

## Top-level fields

| Field | Required | Notes |
| - | - | - |
| `kind` | yes | Always `wasmer.io/App.v0` |
| `owner` | yes | Username or namespace that owns the app (`wasmer whoami`, `wasmer namespace list`) |
| `name` | yes | `^[a-z0-9]([-a-z0-9]*[a-z0-9])?$`; live URL is `https://<name>.wasmer.app` |
| `package` | yes | `.`, `ns/pkg`, or `ns/pkg@1.2.3` |
| `description` | no | Free text |
| `env` | no | `KEY: value` map of plain env vars |
| `cli_args` | no | List of argv entries passed to the command |
| `debug` | no | `true` returns detailed error bodies instead of a generic page |
| `redirect.force_https` | no | Default `true` |
| `enable_email` | no | `true` exposes a `sendmail` binary (needs `sendmail/sendmail` dep for non-PHP) |
| `volumes` | no | `[{name, mount}]` — see `wasmer-edge-volumes-and-s3` |
| `capabilities` | no | `database`, `instaboot`, `cdn_cache`, `ssh` |
| `locality.regions` | no | Pin to regions; exactly **one** region when a database is used |
| `scaling.mode` | no | `single_concurrency` for single-threaded apps (e.g. PHP); omit otherwise |
| `jobs` | no | Cron / deployment-triggered tasks — see `wasmer-edge-jobs-and-observability` |
| `health_checks` | no | Requires `- !http` YAML tag; avoid, see the jobs skill |
| `app_id` | written by CLI | Added automatically by `wasmer deploy`; do not hand-write |
| `annotations` | written by CLI | Build metadata; added automatically |

Unknown fields are **not** rejected locally — the backend rejects them, so a typo shows up as
an opaque GraphQL error at deploy time.

## Regions

| Region | Location | Databases | Volumes |
| - | - | - | - |
| `fr-roub1` | Roubaix, France | yes | yes |
| `us-losa1` | Los Angeles, US | no | no |
| `us-ashburn` | Ashburn, US | no | no |
| `us-hillsboro` | Hillsboro, US | no | no |
| `de-falkenstein` | Falkenstein, Germany | no | no |

Without `locality.regions` the app runs in every region. As soon as you need a database or a
volume, pin `locality.regions: [fr-roub1]` — that is the only region that can host them, and
listing more than one region with a database is rejected with *"Apps with databases must
specify a single region."*

## URLs

| URL | Shape |
| - | - |
| Live | `https://<name>.wasmer.app` |
| Unique/permalink | `https://<short-id>.id.wasmer.app` |
| Dashboard | `https://wasmer.io/apps/<owner>/<name>` |
| MCP/app-db explorer | printed by `wasmer app database list` as `db_explorer_url` |

Read them from `wasmer app info` / the `Live:` line rather than constructing them.

## `wasmer deploy` flags

| Flag | Effect |
| - | - |
| `--build-remote` | Remote autobuild instead of local build |
| `--non-interactive` | Never prompt |
| `--publish-package` | Publish the local package first, then deploy it |
| `--bump` | Auto-bump the package version when publishing |
| `--env-file <path>` | dotenv file for this deployment |
| `--dir <dir>` / `--path <file>` | Where `app.yaml` lives |
| `--owner` / `--app-name` | Override spec |
| `--no-wait` | Don't poll until reachable |
| `--no-default` | Create the version but don't activate it |
| `--no-persist-id` | Don't write `app_id` back into `app.yaml` |
| `--no-validate` | Skip local schema validation |
| `--template <url-or-name>` / `--package <name>` | Bootstrap a new app |
| `--quiet` | Only the success line |
| `-f yaml\|json\|table` | Output format |

## `wasmer app` subcommand map

```
app list                        list apps you own
app create                      create an app (optionally --deploy, --template, --package)
app info / app get              summary / full record (yaml_config, json_config, volumes…)
app logs [APP]                  logs, --max N --from --until --streams stdout|stderr
app version list|get|activate   immutable versions; activate = rollback/rollforward
app deployment list|get|logs    deployment history
app secret create|list|reveal|update|delete|export|import
app database list               managed databases, --with-password
app volume list|credentials|enable-s3|rotate-secrets
app cdn enable|disable|status|purge
app region list                 (hangs on this machine — use the table above)
app delete                      destructive
```

`wasmer cron list|get|invocations|logs|enable|disable` manages jobs.

## Output formats

`-f/--format yaml|json|table|item-table` works on nearly every read command. `json` is the one
to parse in scripts; `yaml` is the one to read when you want the full nested record.
