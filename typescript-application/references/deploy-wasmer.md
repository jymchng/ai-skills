# Deploying to Wasmer Edge

Choosing the right Wasmer deployment model, writing `app.yaml` and `wasmer.toml` from the real schemas, and deploying with versions you can roll back, with every unverified step labelled.

**Verified 2026-11-29** against: Wasmer CLI 7.5.0 (`--help` for `deploy`, `app`, `app secret`, `app version`, `domain`, `package build`), the Wasmer Edge documentation (pages last updated 2026-11-13), Wasmer's own starter repositories, and the WinterJS repository. The config in `templates/typescript-worker/deploy/wasmer/` passes `wasmer package build --check` (and a deliberately broken copy fails it). **Not verified:** any actual deployment to Wasmer Edge, and whether this template's Worker runs correctly under WinterJS. No such deployment was made while writing this guide. Treat the first deploy as an experiment on a throwaway app.

## Vocabulary: do not conflate these

| Term | What it is |
|---|---|
| Wasmer Runtime | The `wasmer` CLI/engine that runs WebAssembly packages locally. |
| Registry | wasmer.io package registry. Packages are described by `wasmer.toml` and published with `wasmer publish`. |
| Edge | The hosting platform. An **app** (`app.yaml`) runs a package from the registry (or `package: .`, a local one). |
| WASIX | Superset of WASI adding sockets and threads; required for "proxy mode" HTTP servers. |
| WinterJS | A WinterCG-compatible JavaScript server, published as the registry package `wasmer/winterjs`. Its repository now carries a **deprecation notice in favour of Edge.js**. |
| Edge.js | Wasmer's newer Node-compatible JavaScript runtime with an optional WebAssembly sandbox (`--safe`), announced March 2026. The Edge deployment docs read for this guide did not describe deploying Node apps with it; verify before relying on it. |

Publishing a package to the registry is **not** deploying an app. `wasmer deploy` does the second and can also do the first (`--publish-package`).

## Pick the model

| Application | Model | Notes |
|---|---|---|
| Static site | Static (`index.html` or a `Staticfile`) | Served from the edge network; auto-detected. |
| Next.js, Astro | Auto-detected JS framework | Wasmer builds and packages it; check the framework starter. |
| JS fetch handler (Hono, Workers-style) | JS service worker on WinterJS (`wasmer deploy --template=js-worker`) | The path this skill's `typescript-worker` template targets. Experimental; WinterJS is being superseded. |
| Rust/Go/other HTTP server | WASIX **proxy** mode | The instance starts a server (default port 80) and Edge forwards requests; reused across requests. |
| Anything that compiles to WASI | **WCGI** | A fresh instance per request, CGI-style; maximum isolation, no shared state. |
| Python, PHP | Auto-detected (`requirements.txt`/`pyproject.toml`, `*.php`) | Frameworks such as Django, Flask, FastAPI, Laravel, WordPress. |
| A conventional Node.js server (Fastify + PostgreSQL + Docker) | **Not a drop-in fit** | Use a container host, or Cloudflare Workers if the code is Workers-compatible. |

## Runtime compatibility checklist

App instances are **stateless and ephemeral**: started on demand and shut down after a short idle period. Before choosing Wasmer, search the app for:

- Node-only APIs (`node:fs`, `child_process`, native add-ons): WinterJS implements WinterCG web APIs, not Node's.
- Writes to the local filesystem or in-process state that must survive. (Volumes exist but are region-bound and read-write-many; the docs warn databases and complex uses do not work well on them.)
- Long-lived background timers, queues or workers.
- WebSockets and raw TCP/UDP: TCP/UDP apps are documented as alpha and not yet exposed.
- Reliance on `process.env` shape: in WinterJS's Cloudflare mode `env` is built natively; validate it on a throwaway deployment (`/ready` in the template).

## CLI

```bash
curl https://get.wasmer.io -sSfL | sh       # install (see docs.wasmer.io for your platform)
wasmer --version                            # 7.5.0 at verification
wasmer self-update
wasmer login
```

`wasmer deploy` (alias `wasmer app deploy`) flags worth knowing, all from the 7.5.0 help:

| Flag | Meaning |
|---|---|
| `--template <name-or-url>` | Create an app from a registry template (`js-worker`, `astro-starter`, …) or a GitHub repository. |
| `--dir <dir>` / `--path <file>` | Where `app.yaml` lives. |
| `--owner <ns>` / `--app-name <name>` | Override or supply owner and name; required in non-interactive mode when absent from `app.yaml`. |
| `--non-interactive` | Never prompt (CI). |
| `--no-default` | Create the version **without making it the active one**, so you can test it first. |
| `--no-wait` | Do not wait for the app to become reachable. |
| `--env-file <file>` | Load variables from a dotenv file for this deployment. |
| `--publish-package`, `--bump` | Publish the package referenced by the app (and bump its version). |
| `--build-remote` | Use Wasmer's remote build instead of building locally. |
| `--no-validate` | Skip local schema validation (do not). |
| `--token`, env `WASMER_TOKEN` | API token, for CI. |

Command flags change between releases: re-run `wasmer deploy --help` before scripting.

## Configuration

Two files, two jobs.

**`app.yaml`: the Edge app** (`wasmer.io/App.v0`)

```yaml
kind: wasmer.io/App.v0      # required constant
name: typescript-worker      # required, ^[a-z0-9]([-a-z0-9]*[a-z0-9])?$
owner: my-namespace          # optional; otherwise prompted or --owner
package: .                   # required: a registry package, or "." for ./wasmer.toml
env:                         # plain variables
  LOG_LEVEL: info
debug: false                 # true shows detailed errors to clients
```

Other documented fields: `description`, `cli_args`, `enable_email`, `redirect.force_https` (default true), `volumes` (`name`, `mount`), `capabilities` (`database.engine: mysql|postgres`, `instaboot`, `cdn_cache`), `health_checks` (HTTP method, path, interval, timeout, thresholds, expected status), `locality.regions`, `scaling.mode: single_concurrency`, and `jobs`. Never invent fields: `wasmer deploy` validates the file locally against the real schema.

**`wasmer.toml`: the package.** The shape of the manifest in Wasmer's own Next.js starter (`wasmer-examples/next-wasmer-starter`, which pins `wasmer/winterjs ^0.3.4`; the registry's latest is 1.2.0), adapted to a single bundled worker:

```toml
[dependencies]
"wasmer/winterjs" = "^1.2.0"

[fs]
"/app" = "./app"

[[command]]
name = "script"
module = "wasmer/winterjs:winterjs"
runner = "wasi"

[command.annotations.wasi]
main-args = ["--mode", "cloudflare", "/app/index.js"]
```

`--mode cloudflare` makes WinterJS call `export default { fetch(request, env, ctx) }`, which is what Hono and the Cloudflare template export. WinterJS's default (WinterCG) mode instead expects `addEventListener("fetch", …)`. Both behaviours are read from the WinterJS source, not exercised here.

Validate locally without deploying: `wasmer package build --check <dir>`.

## Build

Produce one self-contained ESM file. With the `typescript-worker` template, `pnpm build:wasmer` runs Wrangler's dry-run bundler (no network, no upload) and copies `dist/index.js` to the directory `wasmer.toml` maps to `/app`. Confirm the bundle has no `node:` imports. For other frameworks follow the framework's Wasmer starter, which usually emits a `.vercel/output`-style directory.

## Environment variables and secrets

| Kind | Where | Notes |
|---|---|---|
| Plain config | `env:` in `app.yaml` | Visible in the repository. |
| Secrets | `wasmer app secret create NAME VALUE` (also `list`, `reveal`, `update`, `delete`, `export`, `import`), or the dashboard (Settings, Environment Vars) | Pass `--app` or `--app-dir`; run inside the app directory to infer it. The docs print the subcommand as `secrets`; the 7.5.0 help prints `secret`. |
| One-off | `--env-file` at deploy | For the deployment only. |
| Managed database | `capabilities.database` | Edge injects `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`. |

Never commit secrets; never put them in `app.yaml`. A local `.env` is not shipped to production. Validate required variables at startup (the template's `/ready`).

## Persistence

Instances are not storage. Use an external database or object store reachable over the network, or Edge's managed MySQL/PostgreSQL capability (tied to a region; only some regions support databases). Check outbound networking and TLS from a deployed instance, not from your laptop.

## Environments

Use one app per environment (`my-app-staging`, `my-app`), each with its own secrets, so staging never holds production credentials. Alternatively deploy with `--no-default` to get a version URL for testing, then promote.

## Domains

Each app gets `https://<name>.wasmer.app`, or `<name>-<owner>.wasmer.app` if the name is taken, and a per-version URL. For your own domain, add it in the app dashboard (Settings, Domains) and create the DNS records shown; TLS is provisioned for you. `wasmer domain` manages DNS zones from the CLI. Verify the current process in the docs; it is not the same as other hosts.

## CI/CD

```yaml
- run: pnpm install --frozen-lockfile && pnpm test:coverage && pnpm build:wasmer
- run: wasmer deploy --non-interactive --owner "$WASMER_OWNER" --dir deploy/wasmer --no-default
  env:
    WASMER_TOKEN: ${{ secrets.WASMER_TOKEN }}
```

Install the CLI from the official script, store the token as an environment secret behind required reviewers, never run it for pull requests from forks, and never echo the token. Promote with `wasmer app version activate` after verification. (This job shape comes from the help text and is not exercised.)

## Verify a deployment

The exit status means the deployment was accepted. Also check: the app URL answers `/health`; `/ready` proves configuration was read; an authenticated route works; static assets load; `wasmer app logs <app>` shows your output (proxy mode captures stdout and stderr; WCGI captures only stderr, so do not log secrets to either); the custom domain resolves.

## Versions and rollback

Every deployment creates a version with its own URL, and earlier versions stay reachable. `wasmer app version list` shows them and `wasmer app version activate <version>` switches the active one in either direction. Rollback restores code, not data or secrets.

## Testing

| Check | Command | Status |
|---|---|---|
| Manifest is valid | `wasmer package build --check <dir>` | Run; passes for the template, fails for a broken path |
| Bundle builds | `pnpm build:wasmer` | Run |
| Handler behaves | Unit and Workers-runtime tests | Run (they test the same app code) |
| Runs under WinterJS | `wasmer run wasmer/winterjs …` | **Not run** |
| Deploys and serves | `wasmer deploy --no-default` | **Not run** |

## Alternatives and trade-offs

| Option | Strengths | Costs |
|---|---|---|
| Wasmer Edge | Sandboxed multi-language hosting, version URLs, simple CLI | Younger platform, JS runtime story in flux, fewer bindings than Cloudflare |
| Cloudflare Workers | Mature bindings, tooling and tests | Not Node; Cloudflare-specific APIs (`deploy-cloudflare-workers.md`) |
| Container host | Full Node | You operate it |

Wasmer's own comparison page lists Cloudflare Workers as having more points of presence and Wasmer as supporting multithreaded and non-JS apps; it is vendor material, so weigh it accordingly.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Deploy prompts for an owner in CI | No `owner` in `app.yaml` | `--owner` or set it in the file |
| `While parsing the manifest … does not exist` | `[fs]` path wrong | Run `pnpm build:wasmer` first; fix the path |
| App 500s but the CLI succeeded | Runtime error | `wasmer app logs`, temporarily `debug: true` |
| `/ready` returns 503 | Secret or var missing, or `env` unreadable | `wasmer app secret list`; test on a throwaway app |
| Data disappears | Ephemeral instances | External store |
| New version is live unexpectedly | `--no-default` omitted | Use it and promote deliberately |

## Related references

- `deploy-cloudflare-workers.md` — the verified edge target and the shared bundle.
- `mcp-servers.md` — MCP transport constraints on hosted runtimes.
- `build-release-ci.md` — CI conventions.
- `security.md` — secrets and deployment credentials.
