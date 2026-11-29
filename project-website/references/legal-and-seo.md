# Footer pages, Open Graph, logo, DEPLOYMENT.md and CHANGELOG.md

Four requirements that every site built with this skill meets. Each is enforced by
`validate_website.py` (static) and `bun run check:seo` (the rendered site).

## 1. Footer: /terms-of-service, /privacy-policy, /info, /contact

The footer (`src/components/site/site-footer.tsx`, mounted by `layout.tsx`) links to all four on
**every** page. Links wrap on narrow screens (the mobile gate covers all four routes).

| Route | File | Content |
| - | - | - |
| `/terms-of-service`, `/privacy-policy` | `src/lib/legal.ts` → `LegalPage` | Draft text rendered from `site.config.ts` |
| `/info` | `src/lib/legal.ts` | What the site is, operator, source, install command, agent endpoints |
| `/contact` | `contact-form.tsx` + `api/contact/route.ts` | Form: name, email, message, hidden honeypot |

### The legal text is a draft — treat it as one

`legal.ts` describes what the **template** does: contact messages, host server logs, the theme
preference in local storage, and (when the chat is installed) questions sent to OpenRouter. It makes
no compliance claim (the validator rejects "compliant with …"). Before launch you must:

1. Edit it to match the project's real practices: add analytics, cookies, newsletter, payment
   processors, data region, governing law — whatever the project actually does. A policy that omits a
   real practice is wrong, not merely incomplete.
2. Have a qualified person review it.
3. Set `legalReviewed: true` and update `effectiveDate` in `site.config.ts`. Until then the legal pages
   show a "Draft" notice and the validator/`check:seo` print a warning.

Never say in a report that the site is "legally compliant". Say the pages exist, are drafts, and
need review.

### The contact form

Delivery is configured only through the server environment (see `website/.env.example`):

- **Email via Resend:** `RESEND_API_KEY` + `CONTACT_TO_EMAIL` + `CONTACT_FROM_EMAIL`.
- **Webhook:** `CONTACT_WEBHOOK_URL` — any endpoint accepting a JSON POST (Slack/Discord incoming
  webhook, Zapier, Formspree, your own service).
- **Neither:** the route answers `503` and the form shows a `mailto:` link to `contactEmail`. A
  message is never silently dropped.

Guards in the route: Zod validation (field errors returned per field), a honeypot field (`website`)
whose hits get a fake `200` and no delivery, a per-client rate limit (5 / 10 min, in memory per
instance), a 16 KB body cap, header-injection-safe email fields, and no logging of content. On static
hosts (no `/api/contact`) the form is replaced by the `mailto:` link.

Tested end to end against a local webhook sink: valid → delivered; honeypot → `200`, nothing
delivered; invalid → `400` with field messages; 6th post from one client → `429`; unconfigured → `503`
with the mailto fallback.

## 2. Open Graph and Twitter metadata on every public page

Next.js **replaces** `openGraph`/`twitter` when a page defines its own, so a page that sets only a
title silently loses `og:url`, `og:image` and the rest. Therefore:

- Every public page exports `metadata`/`generateMetadata` built with `buildMetadata()`
  (`src/lib/seo.ts`). It always emits: `title`, `description`, canonical URL, `robots`, and
  `openGraph` {type, siteName, locale, title, description, url, images[1200×630 + alt]} and `twitter`
  {summary_large_image, title, description, images}.
- `layout.tsx` sets `metadataBase` (from `SITE.siteUrl`) and sitewide defaults.
- Doc pages are `type: "article"`; archived versions canonicalise to their live counterpart.
- 404 is `noindex`. `robots.ts` + `sitemap.ts` list the public pages and the **latest** docs only.
- The card image is served at **`/og.png`** (generated at build time from name + tagline + monogram;
  or your own `public/og.png`). It is a real `.png` path on purpose: on static hosts an
  extension-less file such as Next's `opengraph-image` convention is served without `image/png`, and
  link-preview crawlers reject it. This was found by testing the static export.
- `siteUrl` must be the real public origin, or previews point at the wrong host.

When you add a page, give it `buildMetadata({ title, description, path })` — a unique title, a 50–160
character description. `check:seo` fails on a missing field, an `og:url` that differs from the
canonical, an `og:image` that is not a 200 image, duplicate top-level titles, and placeholder text
(`{{…}}`, TODO, lorem ipsum) on the legal pages.

## 3. Placeholder logo

If the user supplied no logo the scaffolder ships a monogram (the project's initial on an accent
square): `website/public/logo.svg`, `website/src/app/icon.svg` (favicon) and the same monogram in the
OG card. `site.config.ts` → `logo: { src, alt, isPlaceholder: true }` is the single reference used by
the header and footer. While `isPlaceholder` is true the validator and `check:seo` print a **WARN** so
a launch cannot miss it. Replacing it — files, formats, sizes, favicon, social card — is written out in
the generated `DEPLOYMENT.md`, "Adding your logo". When the user provides a logo, do those steps; do
not leave the placeholder.

## 4. DEPLOYMENT.md and CHANGELOG.md

Both are generated at the project root, rendered with the project's name, URL, contact and (if the chat
is installed) its variable.

- **`DEPLOYMENT.md`** is for a person or another agent: prerequisites, the gates to run first, every
  environment variable (secret or not, where to set it), a target comparison, per-host commands
  (Netlify, Cloudflare, Wasmer, Docker), domain and TLS, adding your logo, legal pages, a curl
  verification checklist, releasing a version, rollback, and a troubleshooting table. Commands that
  were not run against a live account are marked *(untested)* — keep that honesty when you edit it.
  The validator fails if it omits any variable listed in `.env.example` or the logo section.
- **`CHANGELOG.md`** follows Keep a Changelog with an `## [Unreleased]` section. **Every change an
  agent or person makes adds a line under Unreleased** (Added / Changed / Deprecated / Removed / Fixed /
  Security); a release moves it under a dated version heading. `docs/changelog.md` is the site's copy:
  paste the release notes there on release.

Keep both current: if you add an environment variable, a route or a deploy step, update
`DEPLOYMENT.md` and `CHANGELOG.md` in the same change.

## What the gates run

```bash
bun run check:seo http://localhost:3000   # rendered OG/Twitter tags, canonical, footer links, contact, 404, logo
bun run check:mobile http://localhost:3000
```

Both were verified against the production server and against the static export (served by a strict
static server with real content types).
