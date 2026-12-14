# deploy-tako

An agent skill for deploying container, image and Compose apps to a [Tako](https://tako.sh)
private network: set up a workstation or CI identity, write a correct `tako.toml`, deploy,
**verify the live URL**, and operate the app afterwards.

The reason it exists: a Tako deploy that prints a release ID is not a working app. The
failures that matter — a container bound to `127.0.0.1` (502), a hostname whose DNS does not
point at the server (404), an alias where a network ID belongs, a secret not listed in
`secret_env`, an SDK container with a non-`/status` health path — all report "success" at
deploy time and only show up in the public URL. This skill makes the verification a gate
rather than an afterthought.

## Install

Place this directory where your agent loads skills (for Claude Code,
`~/.claude/skills/deploy-tako/` or a project's `.claude/skills/deploy-tako/`). It is discovered
by its `name:` frontmatter (`/deploy-tako`) or by a matching request ("deploy this to Tako",
"my Tako deploy 502s", "write a tako.toml").

## What's inside

| Path | Purpose |
| --- | --- |
| `SKILL.md` | The agent-facing workflow: 8 stages from provisioning to operations. |
| `references/` | Depth on demand: workstation, config, deploy flow, operations, CI, troubleshooting. |
| `scripts/provision.py` | Print/verify provisioning; safe install/join commands. |
| `scripts/scaffold.py` | Write a checked `tako.toml` from flags. |
| `scripts/check.py` | Validate a `tako.toml` against the schema. |
| `scripts/verify.py` | Post-deploy gate: status + live 2xx + verified certificate. |
| `example/` | A runnable Go echo server with a matching `Dockerfile` + `tako.toml`. |

All scripts are Python 3.11+ standard library only. Run them from the skill directory (e.g.
`python3 scripts/check.py example/tako.toml`).

## The checklist the skill enforces

- [ ] `tako network list --json` shows the network with its 32-char ID.
- [ ] `tako status --json` authenticates (membership + API reachability).
- [ ] `scripts/check.py` passes on the project's `tako.toml`.
- [ ] `tako preview` (optional) or `tako deploy --env production` returns a release ID.
- [ ] `scripts/verify.py --app <name>` passes: the app is running in the right environment,
      the public route answers 2xx on `/` and on the health path, and the certificate verifies
      for the hostname with a Let's Encrypt issuer.

## Try it

```bash
cd deploy-tako
python3 scripts/validate_skill.py
python3 -m unittest discover -s tests
```

## Limitations

- Focused on the container / image / Compose production path; `tako dev`, hosted databases/KV
  and workflow features are referenced only where a deploy needs them.
- Route hostnames in the docs use `example.com` placeholders. A real deployment needs a
  hostname whose DNS you point at the server (or a zone wildcard already pointed there).
- `verify.py` shells out to `openssl` for certificate verification.
