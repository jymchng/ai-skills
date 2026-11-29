# Deploying to Wasmer Edge

Status: **configuration validated, deployment not executed.** The files in `deploy/wasmer/` follow
the format in Wasmer's documentation and starter repositories, and `wasmer package build --check`
accepts them. Nobody has deployed this Worker to Wasmer Edge from this template, so treat the
first deployment as an experiment on a throwaway app and read "Known risks" first. General
background is in the skill's `references/deploy-wasmer.md`. Checked 2026-11-29 against Wasmer CLI
7.5.0.

## How it works

Wasmer Edge runs an **app** (`app.yaml`) that points at a **package** (`wasmer.toml`). For
JavaScript, the package depends on the registry package `wasmer/winterjs`, a WinterCG server, and
runs it with `--mode cloudflare` so that a module exporting `default.fetch(request, env, ctx)` (what
this template builds) is served. `pnpm build:wasmer` produces that single-file ESM bundle with
Wrangler's own dry-run bundler and copies it to `deploy/wasmer/app/index.js`; `wasmer.toml` maps that
directory to `/app` inside the sandbox.

Do not confuse the two files: `wasmer.toml` describes a package (dependencies, filesystem, commands)
and is what gets published to the registry; `app.yaml` describes the deployment (name, owner, env,
scaling).

## Known risks (test these first)

| Risk                                  | Why it matters                                                                                                                             | How to check                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| WinterJS is deprecated upstream       | Its repository says it is superseded by Edge.js. Wasmer's current docs and starters still use it, but the platform's direction may change. | Re-read the Wasmer Edge docs before depending on it; keep Cloudflare as the primary target |
| `env` shape in Cloudflare mode        | `getConfig(env)` validates the bindings object with Zod. WinterJS builds `env` natively, and this was not run.                             | `curl $URL/ready`: 200 means configuration was read; 503 means it was not                  |
| `crypto.subtle` / `randomUUID`        | Used for token comparison and request ids; part of WinterCG but unverified here.                                                           | `POST /v1/notes` with the bearer token                                                     |
| Instances are stateless and ephemeral | The in-memory note store loses data when an instance idles out.                                                                            | Replace the store with an external database before real use                                |

## Prerequisites

```bash
wasmer --version            # verified with 7.5.0
wasmer login                # one-time, opens the browser
```

## Build and validate locally

```bash
pnpm build:wasmer           # bundle -> deploy/wasmer/app/index.js
pnpm wasmer:check           # wasmer package build --check deploy/wasmer (local, no network writes)
```

## Configure

Edit `deploy/wasmer/app.yaml`: set `name` (lowercase letters, digits and hyphens) and, for
non-interactive runs, `owner`. Plain variables go under `env:`. Secrets never do:

```bash
cd deploy/wasmer
wasmer app secret create API_TOKEN "<value of at least 16 characters>"
wasmer app secret list
```

(Wasmer's documentation spells the subcommand `secrets`; the 7.5.0 CLI help spells it `secret`.)

## Deploy (not run from this template)

```bash
cd deploy/wasmer
wasmer deploy --no-default          # creates a new version without making it the active one
```

`--no-default` lets you test the version's own URL before promoting it. Promote with
`wasmer app version activate <version>`.

## Verify

```bash
curl --fail "https://<app>.wasmer.app/health"
curl --fail "https://<app>.wasmer.app/ready"
wasmer app logs <app>
```

The CLI exiting 0 means the deployment was accepted, not that the app answers.

## Roll back

```bash
wasmer app version list <app>
wasmer app version activate <previous-version>
```

Every deployment is a new version and previous versions stay reachable, which also helps reproduce
bugs. Secrets and external data are not versioned with the code.

## Custom domains

Add the domain in the app's dashboard (Settings, Domains tab) and create the DNS records it shows;
Wasmer provisions TLS. `wasmer domain` manages DNS zones from the CLI.

## CI

A deploy job needs a Wasmer API token stored as an _environment_ secret and exposed as
`WASMER_TOKEN`, then `wasmer deploy --non-interactive --owner <namespace> --dir deploy/wasmer`.
Do not add it to the pull-request workflow; the Cloudflare job in `.github/workflows/ci.yml` shows
the gating pattern (deploy only from `main` or a manual run behind required reviewers).
