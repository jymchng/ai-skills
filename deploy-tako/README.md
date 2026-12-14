# deploy-tako

An agent skill for deploying container apps to a [Tako](https://tako.sh) private network: set
up a workstation or CI identity, write a correct `tako.toml`, deploy, **verify the live URL**,
and operate the app afterwards.

The reason it exists: a Tako deploy that prints a release ID is not a working app. The
failures that matter — a container bound to `127.0.0.1` (502), a hostname outside a served
zone (404), an alias where a network ID belongs — all report "success" at deploy time and only
show up in the public URL. This skill makes the verification a gate rather than an afterthought.

## Install

Place this directory where your agent loads skills (for Claude Code,
`~/.claude/skills/deploy-tako/` or a project's `.claude/skills/deploy-tako/`). It is discovered
by its `name:` frontmatter (`/deploy-tako`) or by a matching request ("deploy this to Tako",
"my Tako deploy 502s").

## What's inside

| Path | Purpose |
| --- | --- |
| `SKILL.md` | The agent-facing workflow: 8 stages from provisioning to operations. |
| `references/` | Depth on demand: workstation, config, deploy flow, operations, CI, troubleshooting. |
| `scripts/provision.py` | Walk/verify provisioning; prints safe install/join commands. |
| `scripts/scaffold.py` | Write a checked `tako.toml` from flags. |
| `scripts/check.py` | Validate a `tako.toml`. |
| `scripts/verify.py` | Post-deploy gate: status + live 2xx + certificate issuer. |
| `example/` | A runnable Go echo server with a matching `Dockerfile` + `tako.toml`. |

All scripts are Python 3.11+ standard library only.

## The checklist the skill enforces

- [ ] `tako network list --json` shows the network with its 32-char ID.
- [ ] `tako status --json` authenticates (so the CLI and server negotiate).
- [ ] `scripts/check.py` passes on the project's `tako.toml`.
- [ ] `tako deploy --env production` returns a release ID.
- [ ] The public route answers 2xx on `/` and on the health path.
- [ ] The certificate issuer is Let's Encrypt.

## Try it

```bash
python3 scripts/check.py example/tako.toml
python3 scripts/validate_skill.py
```

## Limitations

- Describes the container-deploy path. This Tako release has **no** production Compose backend;
  the skill says so instead of shipping compose examples that cannot deploy.
- Route zones (`*.apps.asyncmove.com`, `*.apps.uvwx.ai`) are the ones the referenced network
  serves; a different network may serve different zones — check `tako.toml` against
  `tako network server list --json` and the user's DNS.
- `verify.py` shells out to `openssl` for the certificate check.
