# Legal pages, contact form, Open Graph metadata, logo, deployment guide and changelog

Every public site built from this skill ships these. The template already contains them;
this document says what exists, how to adapt it, and what must never be claimed.

## What the template ships

| Concern | Files |
|---|---|
| Footer (four links, wraps on mobile) | `src/components/layout/site-footer.tsx`, mounted by the landing page, `(marketing)/layout.tsx` and `(auth)/layout.tsx`; never in the dashboard shell |
| Site data (one place) | `src/lib/site-config.ts`: `appName`, `operatorName`, `contactEmail`, `effectiveDate`, `legalReviewed`, `subprocessors`, `logo` |
| Pages | `src/app/(marketing)/{terms-of-service,privacy-policy,info,contact}/page.tsx` |
| Contact form | `src/components/contact/contact-form.tsx`, `src/server/actions/contact.ts`, `src/lib/schemas/contact.ts`, `src/server/rate-limit.ts` |
| Metadata | `src/lib/seo.ts` (`buildMetadata`), `src/app/opengraph-image.tsx`, `src/app/twitter-image.tsx`, `src/app/robots.ts`, `src/app/sitemap.ts` |
| Logo and favicon | `public/logo.svg`, `src/app/icon.svg`, `src/components/brand/logo.tsx`, `src/lib/og-image.tsx` |
| Ops docs | `DEPLOYMENT.md`, `CHANGELOG.md` at the project root, `src/app/api/health/route.ts` |

## Legal text is a draft

The terms and privacy policy describe what the template does: Better Auth accounts, OAuth
providers, session cookies, Stripe billing, optional Sentry, contact messages. They are
**drafts**. Before launch:

1. Read the privacy policy against the real app. Every new data practice (analytics,
   email delivery, file uploads, new processors, cookies) must be added to the page and to
   `siteConfig.subprocessors`.
2. Fill `operatorName`, `contactEmail`, `effectiveDate`.
3. Have qualified counsel review both pages. Only then set `legalReviewed: true`; while it
   is `false` the pages show a small "draft, not reviewed" notice.
4. Never write that the product is GDPR, CCPA, HIPAA or otherwise compliant, and never
   promise rights or tools (self-service export, deletion) the code does not implement.
   Say what happens (for example "requests are handled by email").

## Contact form rules

- Validation is Zod on the server (`contactSchema`); `noValidate` on the form keeps the
  messages identical with and without JavaScript.
- The honeypot field `website` is hidden off-screen; a filled value gets a fake success and
  nothing is delivered.
- Rate limiting is in-memory (5 per 10 minutes per client address). It does not hold across
  instances: replace it with the shared limiter in `references/rate-limiting.md` when
  running more than one instance. If transactional email (`references/email.md`) is added,
  deliver through it instead of the webhook.
- Delivery: `CONTACT_WEBHOOK_URL` (JSON POST) or, when unset, a `mailto:` link. Messages
  are never stored silently and the webhook URL is never sent to the client.
- User input is only rendered through React (escaped); do not use `dangerouslySetInnerHTML`.

## Metadata rules

Every public page exports `metadata = buildMetadata({ title, description, path })` (or
`generateMetadata` calling it). The helper guarantees unique title, description, canonical,
`openGraph` (title, description, url, siteName, type, locale, images) and `twitter`
(`summary_large_image`, title, description, images), all absolute against
`NEXT_PUBLIC_APP_URL`. Auth pages pass `noIndex: true`; the dashboard layout sets
`robots: { index: false }`. A new public page must also be added to `PUBLIC_PATHS` in
`src/app/sitemap.ts` and, if it should be in the footer, `FOOTER_LEGAL_LINKS`.

## Logo

`siteConfig.logo.isPlaceholder` is `true` until a real logo is supplied. Replacement steps
are in `DEPLOYMENT.md` section 8. Ask the user for the logo; if there is none, keep the
placeholder and say so in the final report. The structural tests print a warning (not a
failure) while the flag is still `true`.

## DEPLOYMENT.md and CHANGELOG.md

Both live at the project root and ship with every generated project. `DEPLOYMENT.md` must
name every variable in `.env.example`: when you add a variable, add its row. `CHANGELOG.md`
follows Keep a Changelog: append every change under `Unreleased` (Added, Changed, Fixed,
Security); on release rename `Unreleased` to the version and date and add a fresh empty
`Unreleased`.

## Verification checklist

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm test:e2e -- e2e/legal-pages.spec.ts   # needs the database and browsers
```

Then the curl checks in `DEPLOYMENT.md` section 9 against the running app.
