# tako.toml

The project config sits at the repository root. `scripts/check.py` enforces the rules below.

## Minimal container app

```toml
name = "my-app"

container = "Dockerfile"

[container_options]
sdk = false
port = 8080
health_path = "/health"

[envs.production]
route = "my-app.apps.asyncmove.com"
network = "0123456789abcdef0123456789abcdef"
servers = ["edge"]
```

## Fields that matter

| Field | Rule |
| --- | --- |
| `name` | Lowercase DNS label `[a-z][a-z0-9-]*[a-z0-9]`, ≤63. It is the app *identity*: changing it deploys a different app. |
| `container` | Path to a Dockerfile built locally by Buildx. Set this **or** `compose`, not both. |
| `container_options.sdk` | `true` only when the app embeds a Tako SDK. `false` means plain HTTP on `port`. |
| `container_options.port` | The port the process listens on **inside** the container. |
| `container_options.health_path` | Must answer 2xx/3xx or the deploy fails its health check. |
| `envs.<env>.route` / `routes` | One hostname or a list. Never both. Each must be unique network-wide. |
| `envs.<env>.network` | The 32-char network **ID**, never the local alias. |
| `envs.<env>.servers` | Server **names** (`edge`), not selectors (`production/edge`). |

## Listener rule

With `sdk = false` the container must listen on `0.0.0.0:<port>`. Binding `127.0.0.1` inside
the container makes Caddy's upstream unreachable — the deploy still "succeeds", but the URL
returns 502. This is the single most common production-only failure.

## Routes

| Pattern | Served? |
| --- | --- |
| `<name>.apps.asyncmove.com` | Yes (on-demand TLS) |
| `<name>.apps.uvwx.ai` | Yes (on-demand TLS) |
| `apps.asyncmove.com`, `apps.uvwx.ai` | Reserved for the Tako catch-all |
| anything else | No Caddy site block → will not resolve through ingress |

`*.apps.<zone>` records already point at the server; do not add DNS records yourself.

## Compose

`[compose]` is a **local `tako dev`** construct. This release has no production Compose
backend. To run several services in production, build one image per service and deploy them as
separate Tako apps, or add the services to the existing Docker stack instead.

## Secrets

`tako.toml` refers to secrets by name only; production interpolation resolves `${NAME}`.
Set them with `tako secret set NAME --env production` (prompts, no shell history) and publish
with `tako secret sync --env production`. Drafts live, encrypted, in `.tako/state.local.json`
— git-ignore `.tako/`.
