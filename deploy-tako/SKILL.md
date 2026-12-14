---
name: deploy-tako
description: "Set up a workstation or CI job and deploy container apps to a Tako private network (tako.sh): install the signed CLI, join the network with a one-time invitation, write a correct tako.toml, deploy with a local Docker build, verify the live HTTPS route and certificate, then operate (status, logs, rollback, scale, stop/delete). Use when asked to deploy to Tako, set up a Tako workstation or CI deploy identity, write or fix tako.toml, debug a Tako deploy that succeeds but serves 502/404, a route that says 'already claimed', a mixed tako/tako-server version, or to roll back/scale/stop an app on Tako. Ships a runnable example app, stdlib-only scripts to provision, scaffold, check and verify a deploy, and a validator."
compatibility: "Tako CLI (installed by the documented installer), outbound TCP 443 to the network servers and tako.sh, and Docker Engine + Buildx for container builds. UDP 51820 is only needed for tako ssh/connect. Python 3.11+ (stdlib only) for scripts/. A one-time invitation from an existing network member is required to join."
license: MIT
argument-hint: "[project path] [--provision | --scaffold | --check | --verify]"
---

# Deploying to Tako

Tako (tako.sh) deploys container images to a private network of Linux servers. A workstation
builds an image locally, uploads it over the authenticated network, and the server runs it
behind Caddy with automatic TLS. Deploying is the easy half; the failure mode that bites is a
deploy that reports success while the URL serves 404 or 502, so every stage here ends in a
command whose output is the evidence, and the deploy is not "done" until the public URL
answers.

## Operating rules (non-negotiable)

1. **A deploy that returns a release ID is not a working app.** Success is
   `curl` returning 2xx on the route *and* the certificate being publicly trusted. Do not
   report otherwise.
2. **Never copy the server's keys to a workstation or CI.** The server's `~/.config/tako` and
   its install directory are its identity. A workstation gets its own keys by joining with
   an invitation; CI gets a deploy-scoped identity. Copying either grants far more than the
   task needs.
3. **`network` in `tako.toml` is the 32-character network *ID*, not the local alias.** The
   alias (`production`) is what this machine calls the network; the ID is what the server
   trusts. Mixing them is the most common config error.
4. **Routes must be unique across the network and inside a served zone.** `*.apps.<zone>` works
   with on-demand TLS; anything else has no Caddy site block and will not resolve.
5. **Publish nothing the user did not choose.** Pick a route with the user, and never read the
   production secret store (`tako secret list`, `tako logs` of a foreign app) as a side effect
   of setup — those need an explicit request.
6. **A gate you did not run is a gate you do not have.** Run `scripts/check.py` before
   deploying and `scripts/verify.py` after; quote their output.

## Stage 0 — Read the checkout before you touch it

Every fact below must be checked against the repository in front of you:

```bash
ls -la
cat tako.toml 2>/dev/null || echo "no tako.toml"
find . -maxdepth 2 -iname 'Dockerfile*' -o -maxdepth 2 -iname 'compose.y*ml'
grep -rn "0.0.0.0" --include='*.go' --include='*.js' --include='*.ts' --include='*.py' . 2>/dev/null | head
```

Record: what builds the image, what port the app listens on, what path returns healthy. If any
of those are unknown, ask — they change `tako.toml` and the health check.

## Stage 1 — The network model (read once)

| Term | Meaning |
| --- | --- |
| Network | A private set of clients and servers, identified by a 32-char **ID**. |
| Alias | This machine's local name for a network (`production`). Local only. |
| Client | A machine/person on the network. Full clients administer; `--deploy` clients can only deploy. |
| Server | A Linux host in the network (`production/edge`), reached over WireGuard; runs `tako-server`. |
| Invitation | A single-use string (`tako-invite-…`) that admits one machine. Expires (default 1 h). |
| Identity | A string a stateless machine (CI) uses via `TAKO_CLIENT_IDENTITY` instead of joining. |

`edge` is a server **name**; `production/edge` is the selector commands want non-interactively.
The server's version (`tako-server --version`) and the CLI's (`tako --version`) should match;
when they do not, a deploy may need `--force` or a version-aligned CLI. See
[references/troubleshooting.md](references/troubleshooting.md).

## Stage 2 — Provision the machine (once per workstation)

Follow the workstation guide's order: install CLI, join network, verify. `scripts/provision.py`
walks the same steps and refuses to run on a machine that already has a membership.

```bash
python3 scripts/provision.py --network-ID <id> --alias production
# or, step by step:
curl -fsSL https://tako.sh/install.sh -o /tmp/tako-install.sh   # read it in full first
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
tako network list --json           # alias + 32-char id
tako network server list --json    # production/edge at <host>:8443
tako doctor                        # "edge UDP <host>:51820 reachable" if WireGuard is up
tako status --json                 # authenticated call; server version + existing apps
```

If `tako status` works, CLI↔server negotiation is fine even when the version strings differ.
Details and the CI variant: [references/workstation.md](references/workstation.md) and
[references/ci-deploy-identity.md](references/ci-deploy-identity.md).

## Stage 3 — Write `tako.toml`

The smallest correct container config:

```toml
name = "my-app"                     # lowercase DNS label, [a-z][a-z0-9-]*[a-z0-9], <=63

container = "Dockerfile"            # built locally by Buildx, shipped as an image

[container_options]
sdk = false                         # true only if the app embeds a Tako SDK
port = 8080                         # the port the container listens on
health_path = "/health"             # must answer 2xx/3xx, or the deploy fails

[envs.production]
route = "my-app.apps.asyncmove.com"
network = "16b39ffe…"               # the 32-char network ID, NOT the alias
servers = ["edge"]                  # server NAMES, not production/edge
```

Rules that matter (the checker enforces them):

- `name` is identity — renaming it deploys a *different* app.
- `route = "..."` **or** `routes = ["...", ...]`, never both.
- Each route is unique network-wide; a second app claiming it fails with "already claimed".
- With `sdk = false`, the container must listen on `0.0.0.0:<port>` and `health_path` must be
  genuinely healthy; binding `127.0.0.1` inside the container gives 502 from Caddy.
- Compose is a local `tako dev` construct; this release has **no** production Compose backend.
  Run several services as separate apps or in the existing Docker stack.

Scaffold or check it:

```bash
python3 scripts/scaffold.py --name my-app --port 8080 --route my-app.apps.asyncmove.com \
    --network <id> --server edge            # writes a tako.toml (refuses to overwrite)
python3 scripts/check.py                    # validates an existing tako.toml
```

Full schema and the Compose caveat: [references/tako-config.md](references/tako-config.md).

## Stage 4 — Deploy

```bash
tako deploy --env production --ci --yes
```

What runs: config validation → server preflight → local Buildx build (linux/amd64 for the
server) → upload → server prepares and starts the release → health check → traffic switch. The
output ends with a release ID and the route. `--dry-run` plans without side effects.

## Stage 5 — Verify the live app (do not skip)

`scripts/verify.py` runs the whole checklist and exits non-zero on any failure:

```bash
python3 scripts/verify.py --route https://my-app.apps.asyncmove.com --health /health
```

It checks: `tako status` state `running` with a healthy instance, the route answers 2xx on `/`
and on the health path, and the certificate issuer is Let's Encrypt. The first HTTPS request
after a deploy can take a few seconds while Caddy issues the certificate.

## Stage 6 — Operate

```bash
tako status --json                    # app state, instances, routes
tako logs --env production --days 1   # app stdout/stderr
tako release list --env production
tako release rollback <release-id> --env production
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

## Failure modes, mapped

| Symptom | Cause | Fix |
| --- | --- | --- |
| `tako.toml` network rejected | alias used, not the 32-char ID | use the ID from `tako network list --json` |
| deploy succeeds, HTTPS 502/timeout | app on `127.0.0.1` or wrong `port` | listen on `0.0.0.0:<port>`, redeploy |
| deploy succeeds, HTTPS 404 | route not in a served zone | use `*.apps.asyncmove.com` or `*.apps.uvwx.ai` |
| `route … already claimed` | another app owns the hostname | choose a different `name`/route |
| `this machine hasn't joined` | no membership | `tako network join` with a fresh invitation |
| invitation expired | older than `--expires-in` | create a new one on the server side |
| deploy fails validating build | no Docker/Buildx | install Docker Engine + Buildx |
| `--server edge` rejected in a script | selector required | use `production/edge` |
| protocol version mismatch | CLI and server differ | `tako upgrade` or align versions; `--force` as a last resort |

## Scripts

| Script | Purpose |
| --- | --- |
| `scripts/provision.py` | Walk install → join → verify; refuses an already-joined machine; local checks only. |
| `scripts/scaffold.py` | Write a checked `tako.toml` from flags; never overwrites. |
| `scripts/check.py` | Validate an existing `tako.toml` (name, ports, network ID shape, route/servers, route-vs-routes). |
| `scripts/verify.py` | Post-deploy verification: status + live 2xx + certificate issuer. |

All are stdlib-only and print a clear pass/fail; `verify.py` returns non-zero when the app is
not actually serving. The `example/` directory is a runnable Go echo server used by the tests.

## Further reading

- [references/workstation.md](references/workstation.md) — provisioning in detail, what lives where.
- [references/tako-config.md](references/tako-config.md) — every `tako.toml` field that matters.
- [references/deploy-flow.md](references/deploy-flow.md) — what `tako deploy` does, stage by stage.
- [references/operations.md](references/operations.md) — status, logs, rollback, scale, delete, backups.
- [references/ci-deploy-identity.md](references/ci-deploy-identity.md) — CI identity and a workflow.
- [references/troubleshooting.md](references/troubleshooting.md) — the failure-mode table, expanded.
