# The website standard

What the template builds, where each piece lives, and how to change it without breaking a rule.

## Layout of a scaffolded project

```
docs/                          the markdown — single source of truth for the LATEST version
  _nav.json                    sections, order, titles
  index.md  getting-started.md  api-reference.md  changelog.md
website/
  versions.json                newest first; the only record of which versions exist
  content/docs/<version>/      frozen snapshots of older versions (+ their own _nav.json)
  src/site.config.ts           name, tagline, install command, features, quickstart, MCP name
  src/lib/docs-versions.ts     client-safe version helpers (reads versions.json)
  src/lib/docs-server.ts       server-only: reads markdown, nav, search, link rewriting
  src/app/                     pages and API routes (below)
  src/components/site/         header, mobile nav, sidebar, pager, copy button, version badge/switcher, search, TOC
  scripts/                     build-pages.mjs  check-mobile.mjs  check-seo.mjs  deploy.mjs  release_docs.py
  src/lib/seo.ts  legal.ts  contact.ts  buildMetadata(), draft legal text, contact logic
netlify.toml  wrangler.jsonc  deploy/wasmer/   one config per host
DEPLOYMENT.md  CHANGELOG.md                     how to deploy; what changed (every change appends)
.github/workflows/website.yml                   typecheck, build, mobile gate, static export
```

## Routes

| Route | Purpose |
| - | - |
| `/` | Hero, features, quickstart, MCP playground |
| `/docs` → `/docs/<latest>` | Redirect to the concrete latest version |
| `/docs/<version>` | That version's `index.md`, with badge, switcher, copy control |
| `/docs/<version>/<slug>` | A page: title, version badge + switcher, source path, **Copy page**, TOC, pager |
| `/docs/latest/...`, `/docs/<slug>` | Redirect to the versioned URL (legacy and alias links keep working) |
| `/api/docs` | JSON map of sections/pages/headings for the search dialog |
| `/api/docs/<version>/<slug>.md` | **Raw markdown**, `text/markdown`; `?download=1` for an attachment |
| `/api/docs/<version>/bundle.md` | Every page of a version concatenated, for LLM context |
| `/api/mcp` | MCP server (Streamable HTTP, JSON-RPC 2.0, stateless, CORS) |
| `/llms.txt` | Machine-readable index pointing at the above |
| `/info`, `/terms-of-service`, `/privacy-policy`, `/contact` | Footer pages; see `legal-and-seo.md` |
| `/og.png`, `/robots.txt`, `/sitemap.xml` | Social card, crawler rules, sitemap of the latest docs |
| `/api/contact` | Contact form endpoint (full-server targets) |
| `/api/chat` | *Optional.* Docs-grounded assistant proxy to `openrouter/free`; see `chat.md` |

## Docs model

- **Latest** version: rendered live from `docs/` (`../docs` next to `website/`, or `repo-docs/` when
  deployed from a bundle). Editing a page changes the site on the next request.
- **Archived** versions: `website/content/docs/<version>/`, extracted from the release's git tag by
  `release_docs.py`. Immutable; their `_nav.json` is the navigation that release shipped with.
- **Nav**: `_nav.json` is `[{ "name": "Section", "docs": [{ "slug": "page", "title": "Title" }] }]`.
  Slugs match `[a-z0-9_-]+`, filenames are `<slug>.md`. Pages not listed are appended under **More**.
  With no `_nav.json` every page is listed alphabetically, `index` first.
- **Title/description** come from the page's first `# heading` and its first paragraph.
- **Links**: write `[x](other-page.md)` or `[x](other-page.md#anchor)`; they become
  `/docs/<version>/other-page#anchor`. `../CHANGELOG.md` maps to the `changelog` page.

## Changing things safely

| Want | Do | Don't |
| - | - | - |
| Rename the project / change tagline | `site.config.ts` | grep components |
| Add a page | create `docs/x.md`, add to `_nav.json` | add a route |
| Different dark/light accent | `globals.css` tokens, `orange-*` classes | restyle per page |
| Add a custom page (blog, pricing) | new route under `src/app/`, add it to `check-mobile.mjs` | skip the gate for it |
| More MCP tools | add to the `tools` array in `api/mcp/route.ts`; list them in `llms.txt` and `validate_website.py` | break the version argument convention |
| Add a docs version | `release_docs.py` | edit `versions.json` or an archived snapshot |

Every tool accepts an optional `version` (default latest); unknown versions fail with a message that
points at `list_doc_versions`. MCP resource URIs are `<mcp-name>://docs/<version>/<slug>`.

## Build modes

- `bun run build` — standalone Node server (Netlify, Docker). All routes.
- `bun run build:pages` — static export to `website/out` for Cloudflare, Wasmer, GitHub Pages. It
  bakes raw markdown to `public/api-data/<version>/<slug>.md`, temporarily moves `src/app/api` out of
  the build (route handlers cannot be exported), builds with `PAGES_EXPORT=1`, then restores it.
  `NEXT_PUBLIC_BASE_PATH` sets a sub-path.

## Versions and releases

`versions.json` is newest first with exactly one `latest` (the first entry). `release_docs.py <new>
--title ...` (1) extracts `docs/` from git tag `v<old>` (or `<old>`; `--from-ref`/`--from-worktree`
override) into `content/docs/<old>/`, (2) marks the old entry archived and inserts the new one. It
refuses to overwrite an existing snapshot or a duplicate version.

Tag first, then move `docs/` on. If you forgot to tag, `--from-ref <commit>` freezes from any commit.

## Known limits

- Search is substring search over titles, headings and body lines of one version; no ranking.
- The static targets have no `/api/mcp`; the copy control uses `/api-data` there.
- The `ui/` components are the subset the site uses; adding shadcn components is fine, but keep them
  out of `src/components/site` and re-run the gates.
- TypeScript errors are not ignored (`next build` runs the type check); fix them rather than loosening.
