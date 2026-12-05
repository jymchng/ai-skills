---
name: wasmer-edge-deploy
description: "Deploy a full-stack web application to Wasmer Edge with the `wasmer` CLI already installed and authenticated on this machine. Use when asked to deploy, host, ship or re-deploy an app to Wasmer, turn a local project into a live HTTPS URL on wasmer.app, check whether a Wasmer app is running, read its logs, or roll a deployment back. Covers app.yaml authoring, remote autobuild (static / Python / Node / Next.js presets), local wasmer.toml packaging, deploy flags, and app lifecycle commands. For the managed SQL database read `wasmer-edge-databases`, for persistent files and S3 object storage read `wasmer-edge-volumes-and-s3`, for env vars and secrets read `wasmer-edge-config-and-secrets`, for cron jobs and monitoring read `wasmer-edge-jobs-and-observability`, and for the end-to-end worked example read `wasmer-edge-fullstack`."
license: MIT
---

# Deploying to Wasmer Edge

Wasmer Edge runs your app as an **app** — a configuration-driven deployment defined by an
`app.yaml` in the project root. Each deploy creates a new immutable **app version** behind a
stable URL. Instances are stateless and autoscale; anything that must survive a restart has to
live in a managed database or a volume (see the sibling skills).

Work from the project directory. Every command below is already authenticated as the user
`wasmer whoami` reports.

## The loop

```
1. Author app.yaml            -> kind/name/owner/package, then capabilities
2. wasmer deploy --build-remote --non-interactive
3. curl the printed URL        -> prove it answers before declaring success
4. wasmer app logs <app>       -> if it does not answer, read the real error
```

Never report "deployed" from the CLI's success banner alone. The banner means the rollout was
accepted, not that your process serves traffic on the routes you care about. Always fetch at
least one real URL afterwards.

## 1. app.yaml

Minimum that deploys a local project (remote autobuild):

```yaml
kind: wasmer.io/App.v0
owner: <your-username>        # from `wasmer whoami`; or a namespace you belong to
name: my-app                  # ^[a-z0-9]([-a-z0-9]*[a-z0-9])?$ — globally unique per owner
package: .                    # `.` = build this directory; or `ns/pkg`, or `ns/pkg@1.2.3`
```

`package` has three forms and the choice drives the whole flow:

| `package` | Meaning | Requirement |
| - | - | - |
| `.` | Upload this directory and let Wasmer build it | No `wasmer.toml` in the dir; pass `--build-remote` |
| `namespace/name` | Deploy a package already in the registry | That package exists |
| `namespace/name@1.2.3` | Pin an exact registry version | That version exists |

Prefer `owner: <user>` + a short `name`; the live URL becomes `https://<name>.wasmer.app`.
App names are globally unique on the wasmer.app domain — if a name is taken, pick another.

Add capabilities as the app needs them: `capabilities.database`, `volumes`, `env`,
`capabilities.ssh`, `jobs`, `capabilities.cdn_cache`, `enable_email`, `scaling`,
`locality.regions`. Those are covered in the sibling skills; the full field list is in
[references/app-yaml-reference.md](references/app-yaml-reference.md).

## 2. Deploy

```bash
# local project, remote build (the normal path)
wasmer deploy --build-remote --non-interactive

# pre-existing registry package referenced by app.yaml
wasmer deploy --non-interactive

# push the local package to the registry and deploy that exact version
wasmer deploy --build-remote --publish-package --bump --non-interactive
```

`--build-remote` is not optional for a local project: without it the CLI looks for a local
`wasmer.toml` and fails with *"references a local package, but no wasmer.toml manifest was
found"*. `--non-interactive` is what makes it safe in an agent loop — without it the CLI
prompts for owner, app name and package version.

On success the CLI prints `Live:` and `Manage:` URLs and then waits for the new version to
become reachable. `--no-wait` skips that wait (useful in scripts; you must then poll yourself).

Useful flags:

| Flag | Effect |
| - | - |
| `--build-remote` | Build on Wasmer's builders instead of locally (required for `package: .` without a manifest) |
| `--non-interactive` | Never prompt; fail instead of asking |
| `--env-file <path>` | Load env vars from a dotenv file for this deploy |
| `--owner <owner>` / `--app-name <name>` | Override the spec file |
| `--dir <dir>` / `--path <app.yaml>` | Deploy some other directory |
| `--no-wait` | Return after the rollout is accepted |
| `--quiet` | Only print the success line |
| `-f yaml` | Machine-readable output |
| `--no-default` | Create the version without making it active (canary before promoting) |

### What the remote builder does

With `package: .` the CLI zips the directory (respecting `.gitignore`), asks the backend to
pick a **preset**, and streams build logs. Presets observed in practice:

| Preset | Detected from | Build | Start |
| - | - | - | - |
| `staticfile` | `index.html` or `Staticfile` at root | copy files | `static-web-server --root=… --port=8080` |
| `python` | `requirements.txt` / `pyproject.toml` | `uv add -r requirements.txt uvicorn`, Flask/FastAPI/Django detected | `uvicorn app:app --interface=wsgi --host 0.0.0.0 --port $PORT` |
| `node-base` | `package.json` | `npm install` (+ `npx next-bundle` for Next.js) | `npm start` / the detected start script |

The build runs in a Debian container and installs Python deps against a **wasix** wheel index
(`https://python-registry.wasix.org/simple`). Two consequences that bite in practice:

- Pin nothing that only exists as a normal manylinux wheel. `psycopg2-binary` is fine
  unpinned (it resolves a wasix build) but **pinning** `psycopg2-binary==2.9.12+wasix.2` fails
  the later `uv add` step even though the earlier pip step accepts it. If you need a database
  driver, either leave it unpinned or use a pure-Python one (`pg8000`).
- `$PORT` is injected into the start command; read `PORT` in your own server if you override it.

### Deploying a hand-written `wasmer.toml`

When you need control the presets do not give, write the manifest yourself and keep
`package: .` — `--build-remote` still resolves it:

```toml
[package]
name = "myuser/my-app"
version = "0.1.0"
description = "Manual package"

[dependencies]
"wasmer/python" = "^3.12.6"

[fs]
"/src" = "./src"

[[command]]
name = "run"
module = "wasmer/python:python"
runner = "wasi"

[command.annotations.wasi]
main-args = ["/src/main.py"]
```

Then `wasmer deploy --build-remote --non-interactive`. To publish it for reuse:
`wasmer package publish` (or `wasmer deploy --publish-package`), which pushes to
`<namespace>/<name>@<version>`.

### Local validation is weaker than the backend

The CLI does not reject unknown `app.yaml` fields, so typos pass locally and the *backend*
rejects the deploy with a GraphQL error. Read those errors literally — for example
`Unsupported database engine 'psql'. Supported engines: mysql, postgres.` is a backend
validation, not a CLI parse failure. Do not "fix" a backend error by editing unrelated fields.

## 3. Operate

All `wasmer app …` reads accept an app as `namespace/name`, an alias, or the app id, and
accept `-f yaml|json|table|item-table`:

```bash
wasmer app list                                  # everything you own
wasmer app info <app>                            # name, owner, URL, dashboard
wasmer app get <app> -f yaml                     # full record incl. yaml_config + json_config
wasmer app logs <app> --max 100                  # stdout+stderr
wasmer app logs <app> --max 100 --streams stderr # stderr only
wasmer app logs <app> --from 2026-01-01T00:00:00 --until 2026-01-01T01:00:00
wasmer app version list <app>                    # v1, v2, … with dav_… ids
wasmer app version activate <dav_id>             # rollback / rollforward (run in the app dir)
wasmer app deployment list <app>                 # every deploy attempt
wasmer app cdn status|enable|disable|purge <app>
wasmer app delete <app>                          # destructive — confirm first
```

`wasmer app logs` is the single most useful debugging tool after a failed deploy: application
startup errors, tracebacks and request lines all land there. In **WCGI** apps only stderr is
captured (stdout is the HTTP response); in proxy-mode apps both are captured.

## Gotchas verified on this machine

- `wasmer deploy` **rewrites your local `app.yaml`**, adding `app_id:` and an `annotations:`
  block. That is normal. Commit it, and do not be surprised by the diff.
- The app name in `app.yaml` and the `Live:` URL are authoritative. Never hand-construct the
  URL from assumptions; read what the CLI printed.
- A deployment can succeed while the app returns a Wasmer-branded error page. `400 Unknown
  hostname` right after creation means DNS has not caught up — retry in a moment.
  `500 Internal Server Error` with *"Application: Error"* means the process itself threw;
  read `wasmer app logs`.
- `wasmer app region list` can hang on this machine. Use the region table in
  [references/app-yaml-reference.md](references/app-yaml-reference.md) instead.
- Health checks in `app.yaml` need an explicit YAML tag (`- !http`) and, once present, can
  make every later `wasmer app get` fail to parse. Avoid them unless required — see
  `wasmer-edge-jobs-and-observability`.

## References

- [references/app-yaml-reference.md](references/app-yaml-reference.md) — every `app.yaml`
  field, regions, URL scheme, and the deploy-flag table in one place.
- [references/troubleshooting.md](references/troubleshooting.md) — errors seen in real
  deployments and what each one actually means.
