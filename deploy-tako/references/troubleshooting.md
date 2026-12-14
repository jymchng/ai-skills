# Troubleshooting

Ordered by how often each one bites. Confirm the symptom before applying the fix.

| Symptom | Cause | Fix |
| --- | --- | --- |
| `tako.toml` network rejected | alias (`production`) used instead of the 32-char ID | Use the `id` from `tako network list --json`. Omit `network` to let Tako pick. |
| Deploy succeeds, HTTPS 502 / timeout | app bound `127.0.0.1` or wrong `port` | Listen on `0.0.0.0:<port>`; `port` must match. Redeploy. |
| Deploy succeeds, HTTPS 404 | route not declared, or DNS not pointed at the server | Declare the route; point DNS at a host from `tako network server list --json`. |
| `Validation error: SDK containers use the /status health endpoint` | `sdk` omitted (defaults true) with another `health_path` | Set `sdk = false` or `health_path = "/status"`. |
| Secret missing in a plain container | not listed in `secret_env` | Add it to `container_options.secret_env`; `tako secret sync`. |
| HTTPS certificate error on first hit | certificate still being issued | Wait a few seconds and retry. For a wildcard route set `[envs.<env>].ssl = "cloudflare"` if the CA requires it. |
| `route … already claimed` | another app owns the hostname | Choose a different `name`/route; routes are network-unique. |
| `this machine hasn't joined` | no membership on this machine | `tako network join` with a fresh invitation. |
| `This invitation has expired` | older than `--expires-in` | Re-run `join` on the same machine to recover if already admitted; otherwise create a new invitation. |
| Deploy fails validating build | no Docker / Buildx | Install Docker Engine with the Buildx plugin. |
| `--server edge` rejected in a script | selector required non-interactively | Use `production/edge`. |
| Protocol version mismatch | CLI/server build mismatch | `tako upgrade` or align versions; deploy with `--force` only as a last resort. |
| `tako ssh` / `connect` fails but deploys work | UDP 51820 blocked | Allow UDP 51820 outbound, or skip SSH features. |
| Health check times out | `health_path` not 2xx or slow | Make the path return 200 quickly; it must not depend on a slow downstream. |
| Container exits immediately | wrong entrypoint / missing binary | Check `tako logs --env production --days 1`; fix the Dockerfile. |
| `Validating configuration` error | bad type/unknown key/route syntax in `tako.toml` | Run `python3 scripts/check.py`. |

## Diagnosing methodically

1. `tako doctor` — is the network and server reachable from this machine?
2. `tako status --json` — is the app `running` in the right environment with a healthy instance?
3. `tako logs --env production --days 1` — did the container start and stay up?
4. `curl -v https://<route>/` — what status does ingress actually return (502 vs 404)?
5. `python3 scripts/check.py` — is the config itself invalid in a way `--dry-run` would catch?

A 502 almost always means the app inside the container is not answering on the expected
port/host. A 404 almost always means the hostname is not a deployed route (or DNS does not
point at the server). Distinguish those two first; they have different fixes.
