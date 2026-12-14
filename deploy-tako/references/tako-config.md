# tako.toml

The project config sits at the repository root. Authoritative JSON schema:
`https://tako.sh/schemas/tako-toml.json` (generated from the CLI's parser). `scripts/check.py`
enforces the rules below.

## Minimal plain-container app

```toml
name = "my-app"

container = "Dockerfile"

[container_options]
sdk = false
port = 8080
health_path = "/health"

[envs.production]
route = "my-app.example.com"
# Optional explicit target (both default: network = first trusted, servers = all):
network = "0123456789abcdef0123456789abcdef"
servers = ["edge"]
```

## Entrypoints (mutually exclusive: `container`, `image`, `[compose]`)

| Field | Meaning |
| --- | --- |
| `container = "Dockerfile"` | Build this Dockerfile locally with Buildx. |
| `image = "registry/name:tag"` | Use a prebuilt image reference. |
| `[compose] file = "compose.yaml"` | Compose application group deployed on one server; services with `x-tako` are apps. |
| `runtime = "bun\|go\|rust"` | Generated production image for that runtime (with `main`, `preset`, `assets`). |

## `[container_options]`

| Field | Default | Rule |
| --- | --- | --- |
| `sdk` | `true` | `true` uses the Tako SDK bootstrap and `/status` health contract; `false` for plain HTTP images. |
| `port` | `3000` | Port inside the container. |
| `health_path` | `/status` | SDK containers must use `/status`; plain images may use e.g. `/health`. |
| `secret_env` | `[]` | Plain images only: secret names delivered as environment variables. |
| `health_host` | — | HTTP `Host` header sent with health checks (plain images). |
| `data_dir` | `/tako/data` | Persistent data directory inside the container. |
| `command` / `entrypoint` | — | Override the image command (`command` is a string list). |
| `user` | — | Map the container identity to the service user's host identity. |

## `[envs.<environment>]`

| Field | Rule |
| --- | --- |
| `route` | One route string. |
| `routes` | List of route strings; mutually exclusive with `route`. |
| `network` | Optional; the 32-char hexadecimal network **ID**, never a local alias. |
| `servers` | Optional; enrolled server **names** or device IDs. Omit to target every server in the network. |
| `idle_timeout` | Seconds; default 300. |
| `ssl` | `letsencrypt` (default) or `cloudflare` (needed for wildcard routes on some setups). |

Every deploy environment (anything except `development`) must define `route` or `routes`.

Route syntax: an exact host (`app.example.com`), a wildcard host (`*.example.com`), or either
with a path (`example.com/api/*`). No scheme, no whitespace, no `:`.

**DNS is separate.** Declaring a route does not create public DNS records — point the host's
DNS at a server from `tako network server list --json` (wildcard DNS for a zone covers
`*.zone`). An undeclared/unknown production route returns 404.

## `name`

Optional (derived from the config directory). Lowercase letters, numbers and hyphens; starts
with a lowercase letter; ends with a letter or number; ≤63 chars. It is the app *identity*:
renaming deploys a different app.

## Secrets

Plain images (`sdk = false`) only receive secrets listed in `container_options.secret_env`;
SDK containers read secrets through the bootstrap envelope. Set secrets with
`tako secret set NAME --env production` (prompts, or reads stdin with `--ci`) and publish
drafts with `tako secret sync --env production`. Drafts live encrypted in `.tako/state.local.json`
— git-ignore `.tako/`. `[vars]` / `[vars.<env>]` are non-secret environment variables.

## Compose

`[compose] file = "compose.yaml"` deploys an application group to one server. Each service
that should be a Tako app declares `x-tako`:

```yaml
services:
  web:
    image: nginx:alpine
    x-tako:
      envs:
        production:
          route: my-app.example.com
```

Compose services declare their routes under `x-tako.envs.<env>`, not under `[envs.*]` in
`tako.toml`. `[envs.<env>].servers` still selects the target server for the group.
