# What `tako deploy` does

`tako deploy --env production --ci --yes` runs these stages in order. Knowing them tells you
where a failure comes from.

| Stage | What happens | Failure looks like |
| --- | --- | --- |
| Configuration validation | Parses `tako.toml`, resolves the env block, checks types/defaults. | Immediate `Validation error` naming the field. |
| Server preflight | Connects over signed HTTPS to the server's advertised `https_port`, checks it accepts the release, checks protocol version. | "this machine hasn't joined", protocol mismatch (`--force` to override). |
| Build | `docker buildx` builds the image for the target server's platform (`linux/amd64` or `linux/arm64`). Skipped with `--image`. | Buildx missing, build error. |
| Upload | Ships the image to the server over the network. | Network/transfer error. |
| Prepare + start | Server unpacks the image and starts the container(s). | Container exits on start (bad entrypoint, crash loop). |
| Health check | Requests `health_path` (`/status` for SDK, `/health` etc. for plain) on `port` until healthy. | Health check timeout → deploy fails, old release stays. |
| Traffic switch | The proxy routes the public hostname to the new release. | Route "already claimed"; 404 if the hostname is not an active deployed route. |

## Planning and other deploy modes

```bash
tako deploy --env production --ci --dry-run
```

Prints the app name, routes and the stages it *would* run, without side effects.

- `tako deploy --image <name@sha256:DIGEST>` — promote a prebuilt registry image by digest
  (no local Docker build; the CI path when building elsewhere).
- `tako build --push <registry/name:tag> [--platform linux/amd64|linux/arm64]` — build and
  push images to a registry without deploying.
- `tako preview [-p 3000] [--env production]` — run the production container locally before
  deploying (uses Docker; no server involved).
- `--force` — attempt a deploy despite a protocol version mismatch; `-y/--yes` skips prompts;
  `-c/--config <path>` selects a different config; `--network` selects a network by alias/ID.

## Reading the output

A good deploy ends with:

```
INFO Release nogit_<sha>-image-<image-sha>
INFO Routes  https://my-app.apps.example.com:8443
```

The port on the route line is the server's configured/advertised HTTPS port (`https_port` in
`tako network server list --json`); a server may advertise 443 or another port such as 8443.
The canonical public URL omits the port when DNS/proxy fronts HTTPS on 443; include the
advertised port when accessing the server directly.

## After a successful deploy

The deploy returning a release ID is necessary but not sufficient. Always run the verification
in `scripts/verify.py` (status + live 2xx + verified certificate). The first HTTPS request
after a deploy can take a few seconds while the certificate is issued — retry once before
declaring failure.
