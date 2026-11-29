---
name: project-website
description: "Create, repair and deploy a documentation website for any software project, in any language: a Next.js site with version-tagged docs (/docs/<version>/<page>), copy-as-markdown on every page, raw-markdown and MCP endpoints for AI agents, llms.txt, search, a mobile-friendly layout enforced by a runnable gate, and deployment to Netlify, Cloudflare Workers or Wasmer Edge with their own CLIs. Use when asked to build a docs site or landing page for a library, CLI or application; to publish docs per release with frozen old versions; to make docs readable by coding agents (llms.txt, MCP, raw .md); to fix a docs site that scrolls sideways on phones; or to deploy with netlify, wrangler or wasmer — e.g. 'make a docs website for this project', 'add versioned docs', 'serve our docs over MCP', 'site overflows on mobile', 'deploy docs to Cloudflare'. Ships a complete working template, a scaffolder, a validator and a release helper."
compatibility: "Requires Python 3.10+ (scaffolder, validator, release helper), Node 20+ and bun or npm (the site itself), and git. Deploying needs the target's CLI and an authenticated account: netlify, wrangler, or wasmer. The mobile gate needs a Playwright Chromium (`npx playwright install chromium`)."
license: MIT
---

# Project Website

A documentation site that a human, a phone and a coding agent can all use, built from one tested
template. The template is language-agnostic: the site documents *markdown in `docs/`*, so it does not
care whether the project is Python, Rust, Go, Mojo or a shell script.

Three properties are **non-negotiable**. Each is enforced by a validator rule and, for the third, a
runnable gate. A site missing any of them is not finished:

1. **Every doc page is version-tagged.** URLs are `/docs/<version>/<page>`; each page shows a
   version badge and a version switcher; old releases are frozen snapshots with an "archived" banner;
   `/docs/latest/...` redirects to the concrete latest version.
2. **Every doc page is copyable as markdown.** A "Copy page" control on the page (copy markdown, copy
   URL, open raw, download `.md`), a raw endpoint `/api/docs/<version>/<page>.md` (`text/markdown`), a
   `bundle.md` per version, and baked static copies for static hosts.
3. **The site is mobile friendly, proven not asserted.** Hamburger nav, a docs drawer, an overflow
   safety net, and `bun run check:mobile` — a Playwright gate that fails on any horizontal overflow at
   320/375/414 px, including after sending MCP playground requests. It runs in CI.

## Operating rules

1. **Run it, do not assert it.** A site is done when `typecheck`, `build` and `check:mobile` ran and
   you can show the output. A static validator pass proves the wiring exists, not that it works.
2. **Docs are the single source of truth.** The latest version renders live from `docs/*.md`; there is
   no second copy to drift. Never paste docs into components.
3. **Frozen means frozen.** Archived versions come from the git tag of that release
   (`website/scripts/release_docs.py`), never from today's `docs/`. Do not edit
   `website/content/docs/<old>/`.
4. **Do not overwrite an existing site or docs.** The scaffolder refuses to merge into `website/` and
   skips existing files; merge by hand and say what you kept.
5. **Never invent project content.** Replace the starter docs, features and quickstart with what the
   project really does, taken from its README and source. A confident page that is wrong is worse than
   a stub.
6. **Ask before outward-facing steps.** Creating a Netlify/Cloudflare/Wasmer project, attaching a
   domain, or deploying publishes to the internet. Confirm the target, account and domain first; use
   `--dry-run` to show the plan. Make new repos/sites private or unlisted until told otherwise.
7. **No secrets in files.** (`OPENROUTER_FREE_API_KEY` included.) Tokens come from the CLI login or CI secrets
   (`NETLIFY_AUTH_TOKEN`, `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`, `WASMER_TOKEN`). The
   validator greps for credential-looking strings.

## Workflow

| # | Stage | Produces | Reference |
| - | - | - | - |
| 0 | Inspect | Existing `docs/`, `website/`, README, version scheme, host, domain | — |
| 1 | Scaffold | `website/`, `docs/`, `netlify.toml`, `wrangler.jsonc`, `deploy/wasmer/`, CI workflow | `scripts/scaffold_website.py` |
| 2 | Write the content | Real `docs/*.md`, `_nav.json`, `site.config.ts` features and quickstart | `references/website-standard.md` |
| 3 | Install and run | `bun install`, `bun run dev` | — |
| 4 | Gates | `typecheck`, `build`, `check:mobile`, validator | `references/mobile.md` |
| 5 | Deploy | A live URL, verified with curl | `references/deployment.md` |
| 6 | Release | New version live, old one frozen | `references/website-standard.md` |
| 7 | Chat (optional) | An "Ask the docs" assistant — **only if `OPENROUTER_FREE_API_KEY` is set** | `references/chat.md` |

### Stage 0 — Inspect

Read before writing: `README.md`, any `docs/`, `CHANGELOG.md`, the version in the manifest
(`pyproject.toml`, `Cargo.toml`, `package.json`, …), the git remote, and `git tag` (are releases
tagged `vX.Y.Z`?). Decide four things and write them down: the project name, the current version, the
install command, the canonical URL (or `""` if none yet). If `docs/` already exists, keep its pages and
write `_nav.json` around them.

### Stage 1 — Scaffold

```bash
python3 <skill>/scripts/scaffold_website.py /path/to/project \
  --project-name my-lib --description "What it does, one sentence." \
  --tagline "Short hero line" --version 1.2.0 \
  --install-command "uv add my-lib" --language python --runtime-support "Python 3.11+" \
  --repo-url https://github.com/OWNER/my-lib --site-url https://docs.example.com
```

Use `--dry-run` first on an existing project. `--language` is the code-fence language for samples
(`python`, `rust`, `go`, `sh`, …). The script renders everything in memory and fails on any unresolved
`{{token}}` before writing a byte. Then:

```bash
cd website && bun install        # npm install also works; commit the lockfile
```

### Stage 2 — Write the content (this is the real work)

- `docs/index.md` — overview with a level-1 heading; link every other page.
- `docs/getting-started.md` — install and a **runnable** first example. Run it yourself.
- `docs/api-reference.md`, `docs/changelog.md` — real ones; the MCP tools `get_api_reference` and
  `get_changelog` serve these slugs (configurable in `site.config.ts` → `slugs`).
- `docs/_nav.json` — sections and order; a page absent from it still appears under **More**, and the
  validator flags it.
- `website/src/site.config.ts` — tagline, features (three honest selling points), `QUICKSTART_MD`
  (replace the install-only block with the smallest working program).
- Internal links between pages are plain `other-page.md` links; the site rewrites them to versioned URLs.

### Stage 3–4 — Run the gates

```bash
cd website
bun run typecheck
mkdir -p repo-docs && cp -r ../docs/. repo-docs/ && bun run build
(cd .next/standalone && PORT=3000 node server.js &)      # or: bun run dev
npx playwright install chromium                           # once
bun run check:mobile http://localhost:3000
python3 <skill>/scripts/validate_website.py ..  --verbose
```

All four must pass. If `check:mobile` fails, read `references/mobile.md` — the failure messages name
the page, width and element. Never weaken the gate (fewer widths, skipped pages) to get green.

### Stage 5 — Deploy

Three targets, each with its own CLI; `website/scripts/deploy.mjs <netlify|cloudflare|wasmer>
[--prod] [--dry-run]` drives them. **Netlify is the only target that serves the full site including
`/api/mcp`.** Cloudflare Workers and Wasmer Edge serve the static export (all pages, search metadata,
raw `.md` files under `/api-data/`, no MCP endpoint). Details, verified commands and pitfalls:
`references/deployment.md`.

After deploying, verify with `curl` — status of `/`, `/docs/latest/getting-started`,
`/api/docs/<version>/index.md` (Netlify) or `/api-data/<version>/index.md` (static), and re-run
`check:mobile` against the live URL.

### Stage 6 — Release a new version

```bash
git tag v1.2.0                    # tag the release you are freezing, BEFORE docs move on
# …edit docs/ for 1.3.0…
python3 website/scripts/release_docs.py 1.3.0 --title "Streaming API"   # freezes 1.2.0 from tag v1.2.0
```

Then update `docs/changelog.md`, re-run the gates, redeploy. The version switcher and the
version-tagged URLs update from `website/versions.json`; never hand-edit it.

### Stage 7 — Optional: the docs chat

Build a chat interface for an AI assistant that answers questions about the docs **only if
`OPENROUTER_FREE_API_KEY` is set in the environment**, and it **always uses the model id
`openrouter/free`** — never another model, never chosen by the client. Check first, without printing
the key:

```bash
[ -n "${OPENROUTER_FREE_API_KEY// }" ] && echo "chat: yes" || echo "chat: no"
```

- `no` → do not add it; say in the report that it was skipped because the key is unset.
- `yes` → `scaffold_website.py` already adds it by default (`--with-chat auto`); on an existing site
  copy `template-chat/` over the project and mount `<ChatWidget />` in `layout.tsx`. The route is
  server-only, grounded in the docs, rate-limited, and the widget stays hidden unless the server
  reports `enabled: true`. The key is set on the host (`netlify env:set …`), never written to a file.

The chat needs a server runtime (Netlify, Docker); on static targets it is hidden by design. Full
design, guards and per-host setup: `references/chat.md`. The validator rules (`chat-*`) fail a wrong
model, a client-controlled model, a key exposed to the browser, or a widget that shows without a key.

## What the site contains

See `references/website-standard.md` for the architecture and every file. In short: Next.js App Router
site; `docs-server.ts` reads markdown from disk; `/docs/[version]/[slug]` pages with badge, switcher,
copy control, table of contents, pager; Cmd/Ctrl+K search; `/api/docs` (+ raw `.md` and `bundle.md`);
`/api/mcp` (JSON-RPC 2.0: seven read-only tools + one resource per page per version); `/llms.txt`;
optionally `/api/chat` + an "Ask the docs" panel (stage 7);
light/dark theme; a Docker image and Caddyfile for bare metal.

## Anti-patterns this skill exists to prevent

- Shipping docs without a version in the URL, so a pasted link silently changes meaning.
- Freezing a release from the working tree instead of its tag (the snapshot then contains the next release).
- A grid or flex child without `min-w-0` — one long JSON response widens the whole page on a phone.
- Publishing before reading the plan: deploying to a shared account or domain without confirming.
- Claiming a deploy works because the CLI exited 0, without fetching the URL.
- Leaving starter placeholder text in the shipped docs.

## Script index

| Script | Purpose |
| - | - |
| `scripts/scaffold_website.py` | Render `template/` into a project; never overwrites, never merges into `website/` |
| `scripts/validate_website.py` | Static rules for the standard (`--template`, `--verbose`, `--json`) |
| `template/website/scripts/release_docs.py` | Freeze the old version from its tag, promote the new one |
| `template/website/scripts/check-mobile.mjs` | The mobile gate (Playwright) |
| `template-chat/` | Optional overlay: `/api/chat`, widget, helpers, `.env.example` (applied by the scaffolder when the key is set) |
| `template/website/scripts/deploy.mjs` | Build and deploy to netlify / cloudflare / wasmer, with `--dry-run` |
| `template/website/scripts/build-pages.mjs` | Static export with baked raw markdown |

Tests: `python3 -m pytest tests -q`.
