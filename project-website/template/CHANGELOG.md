# Changelog

All notable changes to {{project_name}} are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows
[Semantic Versioning](https://semver.org/). Every change made by a person or an agent adds a line
under **Unreleased** (Added / Changed / Deprecated / Removed / Fixed / Security); a release moves
that section under a new dated version heading. The website's changelog page is
`docs/changelog.md`: copy the release's notes there when you release.

## [Unreleased]

## [{{version}}] - {{release_date}}

### Added

- Documentation website (`website/`): version-tagged docs at `/docs/<version>/<page>`, a copy-as-markdown
  control and raw `.md` endpoints on every page, an MCP endpoint and `/llms.txt` for coding agents,
  full-text search, light/dark theme.
- Footer pages `/terms-of-service`, `/privacy-policy`, `/info` and `/contact` (with a contact form),
  linked from every page.
- Open Graph and Twitter card metadata, canonical URLs, `sitemap.xml`, `robots.txt` and a generated
  social image on every public page.
- Placeholder logo and favicon (see `DEPLOYMENT.md`, "Adding your logo").
- Mobile layout enforced by `bun run check:mobile`; SEO and legal-page checks enforced by
  `bun run check:seo`; both run in CI.
- `DEPLOYMENT.md` with deployment guides for Netlify, Cloudflare Workers, Wasmer Edge and Docker.

{{changelog_links}}
