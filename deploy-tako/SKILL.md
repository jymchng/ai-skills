---
name: deploy-tako
description: "Set up a Tako (tako.sh) workstation or CI deploy identity and deploy container, image or Compose apps to a Tako private network: install the signed CLI, join with a one-time invitation, write a correct tako.toml (container, image, [compose], runtime, envs routes/servers/network), deploy with a local build or --image digest, preview locally, verify the live HTTPS route and certificate, then operate (status, logs, rollback, scale, stop, delete, secrets). Use when asked to deploy to Tako, set up a Tako workstation or CI deploy identity, write or fix tako.toml, debug a Tako deploy that succeeds but serves 502/404, a route that says 'already claimed', a secret missing from a plain container, a mixed tako/tako-server version, or to roll back/scale/stop/delete an app on Tako."
compatibility: "Tako CLI (installed by the documented installer), outbound TCP to the network server's advertised HTTPS port (from `tako network server list --json`, e.g. 443 or 8443) and to tako.sh/github.com for the install, and Docker Engine + Buildx for local container/Compose builds. UDP 51820 is only needed for tako ssh/connect. Python 3.11+ (stdlib only) for scripts/. A one-time invitation from an existing network member (or a client identity for CI) is required to join."
license: MIT
argument-hint: "[project path] [--check | --verify | --scaffold]"
---

# Deploying to Tako

Tako (tako.sh) deploys container images and Compose application groups to a private network
of Linux servers. A workstation builds the image locally (or promotes a prebuilt image), ships
it over the authenticated network, and the server runs it behind its HTTP proxy with
automatic TLS. Deploying is the easy half; the failure mode that bites is a deploy that
reports success while the URL serves 404 or 502, so every stage here ends in a command whose
output is the evidence, and the deploy is not "done" until the public URL answers.

Schema reference: `https://tako.sh/schemas/tako-toml.json` (generated from the CLI's parser).
When a field is in doubt, read the schema or run `tako deploy --dry-run`.

## Operating rules (non-negotiable)

1. **A deploy that returns a release ID is not a working app.** Success is
   `curl` returning 2xx on the route *and* the certificate verifying for the hostname. Do not
   report otherwise.
2. **Never copy the server's keys to a workstation or CI.** The server's `~/.config/tako` and
   its install directory are its identity. A workstation gets its own keys by joining with
   an invitation; CI gets a deploy-scoped identity. Copying either grants far more than the
   task needs.
3. **`network` in `tako.toml`, when set, is the 32-character network *ID*, not the local
   alias.** The alias (`production`) is this machine's name for the network and is never
   stored in project config.
4. **A public route only works if DNS points at the server.** Tako's proxy serves the routes
   you declare, but declaring a route does not create DNS records. Confirm the hostname
   resolves to a server in `tako network server list --json` before deploying; an unknown
   production route answers 404.
5. **Publish nothing the user did not choose.** Pick a route with the user, and never read the
   production secret store (`tako secret list`) or a foreign app's logs as a side effect of
   setup — those need an explicit request.
6. **A gate you did not run is a gate you do not have.** Run `scripts/check.py` before
   deploying and `scripts/verify.py` after; quote their output.

## Stage 0 — Read the checkout before you touch it

```bash
ls -la
cat tako.toml 2>/dev/null || echo "no tako.toml"
find . -maxdepth 2 \( -iname 'Dockerfile*' -o -iname 'compose.y*ml' \)
grep -rn "0.0.0.0" --include='*.go' --include='*.js' --include='*.ts' --include='*.py' . 2>/dev/null | head
```

Record: what builds the image (or whether `image = "…"` / `[compose]` / `runtime` is used),
what port the app listens on, what path returns healthy. Ask if any are unknown.

## Stage 1 — The network model (read once)

| Term | Meaning |
| --- | --- |
| Network | A private set of clients and servers, identified by a 32-char **ID**. |
| Alias | This machine's local name for a network (`production`). Local only. |
| Client | A machine/person on the network. Full clients administer; `--deploy` clients can only deploy. |
| Server | A Linux host in the network (`production/edge`) running `tako-server`, reached for management/deploy over HTTPS on its advertised `https_port`; WireGuard is for `tako ssh`/`connect` and cross-server traffic. |
| Invitation | A single-use string (`tako-invite-…`) that admits one machine. Expires (default 1 h, max 1 day). |
| Identity | A string a stateless machine (CI) uses via `TAKO_CLIENT_IDENTITY` instead of joining. |

`edge` is a server **name**; `production/edge` is the selector commands want non-interactively.
`tako --version` and the server's `tako-server --version` should match; when they do not, a
deploy can still fail protocol negotiation even if `status` works. See
[references/troubleshooting.md](references/troubleshooting.md).

## Stage 2 — Provision the machine (once per workstation)

Follow the guide's order: install CLI, join network, verify.

```bash
python3 scripts/provision.py --print-install     # the exact commands, to run by hand
# or step by step:
curl -fsSL https://tako.sh/install.sh -o /tmp/tako-install.sh
less /tmp/tako-install.sh                        # read it in full before running it
sh /tmp/tako-install.sh
export PATH="$HOME/.local/bin:$PATH" && tako --version
```

Join with the invitation **on stdin**, never in shell history, and shred it:

```bash
umask 077
tako network join --invitation-stdin --alias production < ./invitation
shred -u ./invitation
```

Verify (all must pass before you deploy anything):

```bash
python3 scripts/provision.py --check      # runs the four checks below and reports
tako network list --json                  # alias + 32-char id
tako network server list --json           # production/edge, host, https_port
tako doctor                               # "edge UDP <host>:51820 reachable" if WireGuard is up
tako status --json                        # authenticated call; server version + existing apps
```

`scripts/provision.py` never runs the installer or the join for you — both need a read and a
secret. Details and the CI variant: [references/workstation.md](references/workstation.md)
and [references/ci-deploy-identity.md](references/ci-deploy-identity.md).

## Stage 3 — Write `tako.toml`

Smaller plain-container config (sdk = false, so the container speaks plain HTTP):

```toml
name = "my-app"                     # optional; derived from directory; lowercase DNS label

container = "Dockerfile"            # OR image = "registry/name:tag" OR [compose] OR runtime = "bun|go|rust"

[container_options]
sdk = false                         # default true; true | false (SDK uses /status health)
port = 8080                         # default 3000
health_path = "/health"             # default /status; plain images only differ from /status
secret_env = ["DATABASE_URL"]       # plain images: list secrets delivered as env vars

[envs.production]
route = "my-app.example.com"        # exact host, *.wildcard, or host/path; or routes = [...]
network = "0123456789abcdef0123456789abcdef"   # optional; 32-char ID, never the alias
servers = ["edge"]                  # optional; enrolled server names; omitted = every server
```

Rules that matter (the checker enforces them):

- `name` is identity — renaming it deploys a *different* app.
- `container`, `image`, and `[compose]` are mutually exclusive; `runtime = "bun|go|rust"` is
  the generated-image alternative.
- `route = "..."` **or** `routes = ["...", ...]`, never both; each route is unique
  network-wide (a second app claiming it fails with "already claimed").
- `sdk` defaults to `true`, and an SDK container uses `/status`, so setting `health_path` to
  anything else while `sdk` is true fails validation; set `sdk = false` for plain images.
  Plain images must listen on `0.0.0.0:<port>`; binding `127.0.0.1` gives 502.
- `[compose]` **is** deployable in production: `[compose] file = "compose.yaml"` with each
  service declaring routes under `x-tako.envs.<env>.route`.
- Secrets for a plain image are only delivered if listed in `container_options.secret_env`;
  SDK containers read them through the bootstrap envelope.

Scaffold or check it:

```bash
python3 scripts/scaffold.py --name my-app --port 8080 --route my-app.example.com \
    --network <id> --server edge            # writes a tako.toml (refuses to overwrite)
python3 scripts/check.py                    # validates an existing tako.toml
```

Full schema and the Compose shape: [references/tako-config.md](references/tako-config.md).

## Stage 4 — Preview and deploy

```bash
tako preview -p 3000                        # run the production container locally first
tako deploy --env production --ci --yes     # builds locally, ships, starts, health-checks
```

Other ways to deploy:

```bash
tako deploy --env production --ci --image registry/name@sha256:<digest>   # prebuilt image
tako build --push registry/name:tag --platform linux/amd64                 # build/push only
```

What runs: config validation → server preflight → local Buildx build (the server's platform,
linux/amd64 or linux/arm64) → upload → server prepares and starts the release → health check →
traffic switch. Output ends with a release ID and the route. `--dry-run` plans without side
effects. `--force` attempts deploy despite a protocol version mismatch (last resort).

## Stage 5 — Verify the live app (do not skip)

`scripts/verify.py` runs the whole checklist and exits non-zero on any failure:

```bash
python3 scripts/verify.py --route https://my-app.example.com --health /health --app my-app
```

It checks: `tako status` state `running` in that environment with a healthy instance, the
route answers 2xx on `/` and on the health path, and the certificate verifies against the
system trust store, matches the hostname, and is issued by Let's Encrypt. Pass `--allow-other-ca`
for a verified non-Let's-Encrypt CA. The first HTTPS request after a deploy can take a few
seconds while the certificate is issued.

## Stage 6 — Operate

```bash
tako status --json                    # app state, instances, routes (no --env flag)
tako logs --env production --days 1   # app stdout/stderr (default --days 3)
tako release list --env production
tako release rollback <release-id> --env production -y
tako scale 2 --env production
tako stop  --env production           # preserves replica counts
tako start --env production
tako delete --env production --server production/edge --yes
```

Rollback restores containers and config only — **not** database contents, and Tako backups
never include Docker named volumes. See [references/operations.md](references/operations.md).

## Stage 7 — CI (deploy-only identity)

```bash
# on a machine with admin access:
tako network client add my-app-ci --network production \
  --deploy my-app/production --identity > my-app-ci.identity
```

Store the identity as a protected secret (`TAKO_CLIENT_IDENTITY` on GitHub), delete the file,
and the job is just `tako deploy --env production --ci`. A deploy identity cannot read secrets,
logs or administer the network. A self-hosted runner must be dedicated to trusted workflows.
Detail: [references/ci-deploy-identity.md](references/ci-deploy-identity.md).

## Failure modes, mapped

| Symptom | Cause | Fix |
| --- | --- | --- |
| `tako.toml` network rejected | alias used, not the 32-char ID | use the ID from `tako network list --json` |
| deploy succeeds, HTTPS 502/timeout | app on `127.0.0.1` or wrong `port` | listen on `0.0.0.0:<port>`, redeploy |
| deploy succeeds, HTTPS 404 | route not declared, or DNS not pointed at the server | check `status --json` routes; point DNS at the server |
| `route … already claimed` | another app owns the hostname | choose a different `name`/route |
| validation error `SDK containers use the /status health endpoint` | `sdk` omitted/true with another `health_path` | set `sdk = false` or `health_path = "/status"` |
| secret missing in a plain container | not listed in `secret_env` | add to `container_options.secret_env` or sync drafts |
| `this machine hasn't joined` | no membership | `tako network join` with a fresh invitation |
| invitation expired | older than `--expires-in` | re-run join to recover if already admitted, else new invitation |
| deploy fails validating build | no Docker/Buildx | install Docker Engine + Buildx |
| `--server edge` rejected in a script | selector required | use `production/edge` |
| protocol version mismatch | CLI and server differ | `tako upgrade` or align versions; `--force` as a last resort |

## Scripts

| Script | Purpose |
| --- | --- |
| `scripts/provision.py` | Print install/join commands; verify a provisioned machine; refuses an already-joined machine for join. |
| `scripts/scaffold.py` | Write a checked `tako.toml` from flags; never overwrites unless `--force`. |
| `scripts/check.py` | Validate an existing `tako.toml` against the schema (types, defaults, routes, network ID). |
| `scripts/verify.py` | Post-deploy gate: status + live 2xx + verified certificate. |

All are stdlib-only and print a clear pass/fail; `verify.py` returns non-zero when the app is
not actually serving. The `example/` directory is a runnable Go echo server used by the tests.

## Further reading

- [references/workstation.md](references/workstation.md) — provisioning in detail, what lives where.
- [references/tako-config.md](references/tako-config.md) — every `tako.toml` field that matters.
- [references/deploy-flow.md](references/deploy-flow.md) — what `tako deploy` does, stage by stage.
- [references/operations.md](references/operations.md) — status, logs, rollback, scale, delete, backups.
- [references/ci-deploy-identity.md](references/ci-deploy-identity.md) — CI identity and a workflow.
- [references/troubleshooting.md](references/troubleshooting.md) — the failure-mode table, expanded.
