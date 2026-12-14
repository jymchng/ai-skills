# Provisioning a workstation

A workstation builds images locally and deploys them over the network. It is a **development**
role; it must never reuse the server's identity.

## What you need first

| Item | Where it comes from |
| --- | --- |
| A one-time invitation (`tako-invite-…`) | An existing full member runs `tako network client add <name> --network production` on a machine with access. |
| Outbound TCP to the server's advertised HTTPS port | From `tako network server list --json` (`https_port`, e.g. 443 or 8443). Management/deploy runs over signed HTTPS on this port. |
| Outbound TCP 443 to `tako.sh` and `github.com` | For the installer and release download. |
| Outbound UDP 51820 | Only for `tako ssh` / `tako connect`; deploys work without it. |
| Docker Engine + Buildx | Only when the app builds an image locally. |

An invitation expires (default 3600 s; `--expires-in` allows up to 86400). Create it when the
machine is ready, not before.

## Phase 1 — Install the CLI

```bash
curl -fsSL https://tako.sh/install.sh -o /tmp/install-tako-cli.sh
less /tmp/install-tako-cli.sh          # read it before running it
sh /tmp/install-tako-cli.sh
export PATH="$HOME/.local/bin:$PATH"
tako --version
```

The installer downloads `tako`, `tako-dev-server` and `tako-dev-proxy` from the
`tako-sh/tako` GitHub release, verifies the archive against a SHA-256 manifest whose RSA
**and** ML-DSA-65 signatures it checks against embedded roots, and writes only into
`~/.local/bin` (and `~/Applications` on macOS). Make `PATH` permanent in the shell profile.

## Phase 2 — Join the network

Interactive:

```bash
tako network join        # paste the invitation at the protected prompt; accept the suggested alias
```

Non-interactive (agents, CI images) — keep the invitation out of history, then shred it:

```bash
umask 077
# write the invitation into ./invitation by whatever secret-handling method you use
tako network join --invitation-stdin --alias production < ./invitation
shred -u ./invitation
```

The CLI generates this machine's signing, WireGuard and encryption keys locally under
`~/.config/tako/`. The invitation is single-use; if a join is interrupted after the server
admitted the device, rerun the same command on the same machine to recover.

## Phase 3 — Verify before deploying

```bash
tako network list --json          # alias + 32-char id + this device
tako network server list --json   # production/edge, host, https_port
tako doctor                       # "edge UDP <host>:51820 reachable" when WireGuard is up
tako status --json                # authenticated call
```

`tako status` succeeding proves the CLI is authenticated and the network API answers. It does
**not** prove deploy protocol compatibility: the deploy path checks the server's protocol
version before building, and can fail on a CLI/server version mismatch (`--force` attempts it
anyway). Align versions with `tako upgrade` if the deploy reports a mismatch.

`tako status` works over the server's advertised HTTPS port; WireGuard/UDP 51820 is only
required for `tako ssh` and `tako connect`. Do not copy `~/.config/tako` between machines.

## What lives where

| Path | Contents |
| --- | --- |
| `~/.local/bin/tako*` | CLI binaries. |
| `~/.config/tako/` | This machine's membership and keys (`networks/`, `network-keys/`). Back it up; it cannot be recovered from the repo. |
| `~/.local/share/tako/` | Runtime state and cached assets. |
| `<project>/.tako/state.local.json` | Worktree-local secret drafts (git-ignore it). |
| `<project>/tako.toml` | App config (commit it). |

## Scripted path

`scripts/provision.py` wraps the read-only verifications and prints safe commands:

```bash
python3 scripts/provision.py --check            # verify a provisioned machine
python3 scripts/provision.py --print-install    # the exact install commands
python3 scripts/provision.py --print-join --alias production
```
