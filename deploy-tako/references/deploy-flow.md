# What `tako deploy` does

`tako deploy --env production --ci --yes` runs these stages in order. Knowing them tells you
where a failure comes from.

| Stage | What happens | Failure looks like |
| --- | --- | --- |
| Configuration validation | Parses `tako.toml`, resolves the env block. | Immediate error naming the field. |
| Server preflight | Connects over the network, checks the server accepts the build. | "this machine hasn't joined", version mismatch. |
| Build | `docker buildx` builds the image for `linux/amd64` (the server's platform). | "validating build", Buildx missing, build error. |
| Upload | Ships the image to the server over the network. | Network/transfer error. |
| Prepare + start | Server unpacks the image and starts the container. | Container exits on start (bad entrypoint, crash loop). |
| Health check | Requests `health_path` on `port` until healthy or timeout. | Health check timeout → deploy fails, old release stays. |
| Traffic switch | Caddy routes the public hostname to the new release. | Route "already claimed", 404 if hostname outside a served zone. |

## Planning first

```bash
tako deploy --env production --ci --dry-run
```

Prints the app name, routes and the stages it *would* run, without side effects. Use it to
catch config mistakes before building.

## Reading the output

A good deploy ends with:

```
INFO Release nogit_<sha>-image-<image-sha>
INFO Routes  https://my-app.apps.asyncmove.com:8443
```

The `:8443` in the route line is the server's internal HTTPS port; the **public** URL is the
bare `https://my-app.apps.asyncmove.com` on 443. Do not hand someone the `:8443` form.

## After a successful deploy

The deploy returning a release ID is necessary but not sufficient. Always run the verification
in `scripts/verify.py` (status + live 2xx + certificate). The first HTTPS request after a
deploy can take a few seconds while Caddy issues the certificate — retry once before declaring
failure.
