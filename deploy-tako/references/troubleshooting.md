# Troubleshooting

Ordered by how often each one bites. Confirm the symptom before applying the fix.

| Symptom | Cause | Fix |
| --- | --- | --- |
| `tako.toml` network rejected | alias (`production`) used instead of the 32-char ID | Use the `id` from `tako network list --json`. |
| Deploy succeeds, HTTPS 502 / timeout | app bound `127.0.0.1` or wrong `port` | Listen on `0.0.0.0:<port>`; the `port` must match. Redeploy. |
| Deploy succeeds, HTTPS 404 | route hostname outside a served zone, or not switched | Use `*.apps.asyncmove.com` or `*.apps.uvwx.ai`; check `tako status --json` routes. |
| HTTPS certificate error on first hit | Caddy still issuing | Wait a few seconds and retry; persistent failure → check on-demand TLS gating server-side. |
| `route … already claimed` | another app owns the hostname | Choose a different `name`/route; routes are network-unique. |
| `this machine hasn't joined` | no membership on this machine | `tako network join` with a fresh invitation. |
| `This invitation has expired` | older than `--expires-in` | Create a new invitation (default 1 h). |
| Deploy fails validating build | no Docker / Buildx | Install Docker Engine with the Buildx plugin. |
| `--server edge` rejected in a script | selector required non-interactively | Use `production/edge`. |
| `tako --version` differs from server | CLI/server build mismatch | `tako upgrade`, or install a matching release; deploy with `--force` only as a last resort. |
| `tako ssh` / `connect` fails but deploys work | UDP 51820 blocked | Allow UDP 51820 outbound, or skip SSH features. |
| Health check times out | `health_path` not 2xx or slow | Make the path return 200 quickly; it must not depend on a slow downstream. |
| Container exits immediately | wrong entrypoint / missing binary | Check `tako logs --env production --days 1`; fix the Dockerfile. |
| Secret shows as missing in the app | draft never published | `tako secret sync --env production`, or redeploy (deploy publishes drafts). |

## Diagnosing methodically

1. `tako doctor` — is the network and server reachable from this machine?
2. `tako status --json` — is the app `running` with a healthy instance?
3. `tako logs --env production --days 1` — did the container start and stay up?
4. `curl -v https://<route>/` — what status does ingress actually return (502 vs 404)?
5. `python3 scripts/check.py` — is the config itself invalid in a way the deploy tolerated?

A 502 almost always means the app inside the container is not answering on the expected
port/host. A 404 almost always means the hostname is not a deployed route. Distinguish those
two first; they have different fixes.
