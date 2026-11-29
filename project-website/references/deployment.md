# Deployment guide

Three targets, each driven by its own CLI. `node website/scripts/deploy.mjs <target> [--prod]
[--dry-run]` wraps the commands below; run `--dry-run` first and show the plan before anything is
published.

| | Netlify | Cloudflare Workers | Wasmer Edge |
| - | - | - | - |
| CLI | `netlify` | `wrangler` | `wasmer` |
| What is served | **Full site** (SSR) | Static export | Static export |
| `/api/mcp` + `/api/docs` | yes | no | no |
| Raw markdown | `/api/docs/<v>/<page>.md` | `/api-data/<v>/<page>.md` | `/api-data/<v>/<page>.md` |
| Config | `netlify.toml` | `wrangler.jsonc` | `deploy/wasmer/Staticfile`, `settings/config.toml` |
| Verified by this skill's author | **deployed and served** | config validated with `wrangler deploy --dry-run` | config copied from the official template; **not deployed** |

If the MCP endpoint matters, use Netlify (or Docker). The static targets still satisfy the
non-negotiables: versioned URLs, copy-as-markdown (the copy control falls back to the baked
`/api-data` files), mobile gate.

## Before any deploy

1. `typecheck`, `build`, `check:mobile` and the validator pass (see SKILL.md stage 3–4).
2. The user has confirmed the **target, account/team and domain**. Publishing is outward-facing.
3. Credentials come from the CLI login or environment, never from a file you write.

---

## Netlify (full server)

Verified end to end on a real site. Uses the root `netlify.toml`.

```bash
netlify login                                   # or: netlify login --request "msg" --json → give the URL to the user
netlify api listAccountsForUser | grep -E '"slug"|"name"'   # the account SLUG, not the team name
netlify sites:create --name my-lib-docs --account-slug <slug>   # also links the folder
netlify deploy --build --prod                   # run from the repo root
```

Pitfalls (each one cost a failed deploy):

- `sites:create ... --account-slug <team name>` returns `404: Not Found`. Use the slug from
  `listAccountsForUser`; they differ.
- `publish` in the root `netlify.toml` is **`website/.next`**, resolved from the repo root. A bare
  `.next` makes the Next.js plugin fail with "publish directory was not found".
- `netlify sites:create` appends `.netlify` to `.gitignore`; commit that line.
- Build time is ~2 minutes; it is not hung.
- Git-connected builds are not set up by the CLI deploy. Link the repo in the Netlify UI if wanted;
  that path is untested here.

Custom domain `docs.example.com`:

```bash
netlify api updateSite --data '{"site_id":"<id>","body":{"custom_domain":"docs.example.com"}}'
netlify api getDnsZones | grep '"name"'          # is the parent zone on Netlify DNS?
```

- Zone on Netlify DNS: the `NETLIFY` record for the subdomain is created automatically. TLS follows;
  `netlify api provisionSiteTLSCertificate --data '{"site_id":"<id>"}'` can be retried. Expect up to
  ~3 minutes before `curl -sI https://docs.example.com` stops failing with a certificate error
  (curl exit 60 / status 000) — poll, do not assume failure.
- Zone elsewhere: add a CNAME `docs` → `<site>.netlify.app` at the DNS host.

Verify: `curl -s -o /dev/null -w '%{http_code}' https://docs.example.com/docs/latest/getting-started`
→ `200`, and the MCP call `curl -s -X POST …/api/mcp -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`.

CI: set `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID` as secrets; run `netlify deploy --build --prod`.

---

## Cloudflare Workers (static assets, via wrangler)

The root `wrangler.jsonc` is an assets-only Worker serving `website/out` (no `main`). Wrangler's
`--dry-run` accepted it ("Read N files from the assets directory").

```bash
wrangler login                                  # or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID in CI
node website/scripts/deploy.mjs cloudflare      # = build:pages, then `wrangler deploy` from the root
```

Notes:

- `compatibility_date` is required; the scaffolder sets it to the release date. Use today's date for a
  fresh deploy if wrangler complains the date is in the future.
- `not_found_handling: "404-page"` serves the exported `404.html` with status 404.
  (`"single-page-application"` would return `index.html` with 200 — wrong for a docs site.)
- Custom domain: add `"routes": [{ "pattern": "docs.example.com", "custom_domain": true }]`. The
  parent zone must be on the same Cloudflare account. `"workers_dev": false` turns off the
  `*.workers.dev` URL.
- Static assets requests are free and unlimited per Cloudflare's docs; Range requests return the full
  file (200, not 206) — irrelevant for docs.
- Secrets are not uploaded by `wrangler deploy`; this site has none.

Verify: `curl -s -o /dev/null -w '%{http_code}' https://<worker>.<subdomain>.workers.dev/docs/<version>/getting-started`.

### Full server on Cloudflare (MCP endpoint) — untested

Cloudflare's guide says to use **vinext** for new Next.js apps and **OpenNext**
(`@opennextjs/cloudflare`) only to maintain existing ones. An OpenNext setup per the official guide:

```jsonc
// wrangler.jsonc
{ "name": "my-lib-docs", "main": ".open-next/worker.js", "compatibility_date": "<today>",
  "compatibility_flags": ["nodejs_compat"],
  "assets": { "directory": ".open-next/assets", "binding": "ASSETS" }, "observability": { "enabled": true } }
```

```ts
// open-next.config.ts
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
export default defineCloudflareConfig();
```

`package.json`: `"deploy": "opennextjs-cloudflare build && opennextjs-cloudflare deploy"`.

**Risk to check before promising MCP on Cloudflare:** `docs-server.ts` reads markdown from disk at
request time, and Workers have no general filesystem. Whether the traced `repo-docs/` files are
readable inside the Worker was **not verified**. If a Worker-served MCP endpoint is a requirement,
prove `tools/call get_doc` against the deployed URL, or bake the docs into a module at build time.

---

## Wasmer Edge (static, via wasmer)

`deploy/wasmer/` follows the official `wasmer-examples/static-website` template: a `Staticfile`
(`root: public`) plus `settings/config.toml` for Static Web Server, with the site in `public/`.

```bash
wasmer login                                     # or WASMER_TOKEN in CI
node website/scripts/deploy.mjs wasmer           # build:pages → copy website/out → deploy/wasmer/public → `wasmer deploy`
```

`wasmer deploy` flags useful in CI (from `wasmer deploy --help`, wasmer 7.5): `--non-interactive`,
`--app-name <name>`, `--owner <namespace>`, `--token <t>`, `--no-wait`, `--bump`, `--path <dir>`.
First run without them is interactive and writes an `app.yaml` (`kind: wasmer.io/App.v0`) next to the
Staticfile — commit it. `wasmer app logs`, `wasmer app info` inspect the result.

Status: **not deployed by this skill's author** (no Wasmer account in the test environment). The layout
mirrors the vendor's own template and the CLI flags above were read from the installed CLI, but the
docs pages for app configuration and custom domains could not be fetched while writing this. Before
promising a custom domain, read the current Wasmer Edge docs for the CNAME target and verify with
`curl`. The deploy folder's `public/` is rebuilt on every run and is git-ignored by convention; do not
edit it by hand.

Local preview of the static export (any target): `npx serve website/out`.

---

## Bare metal (Docker)

`website/Dockerfile` builds the standalone server with the docs baked in (build from the project root):

```bash
docker build -f website/Dockerfile -t my-lib-docs . && docker run --rm -p 3000:3000 my-lib-docs
```

`website/Caddyfile` is an example for TLS termination in front of it. This is the other full-server
(MCP) option besides Netlify.

## GitHub Pages

`bun run build:pages` produces `website/out`; publish it with `actions/upload-pages-artifact` and
`actions/deploy-pages`. Set `NEXT_PUBLIC_BASE_PATH=/<repo>` for project sites served under a sub-path.
