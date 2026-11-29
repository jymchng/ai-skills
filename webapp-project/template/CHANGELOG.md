# Changelog

All notable changes to this project are recorded here, in the format of
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Every change appends an entry
under `Unreleased` (Added, Changed, Fixed, Security). A release moves `Unreleased` into a
new dated version heading.

## [Unreleased]

### Added

### Changed

### Fixed

### Security

## [0.1.0] - 2026-01-01

### Added

- Next.js App Router application with TypeScript, Tailwind CSS and shadcn/ui primitives.
- PostgreSQL schema and migrations with Drizzle ORM; multi-tenant organisations,
  memberships, roles and projects.
- Better Auth sign-in and sign-up with email/password and up to 16 optional OAuth providers.
- Stripe subscription billing example with a signature-verified webhook.
- Public site footer linking to `/terms-of-service`, `/privacy-policy`, `/info` and
  `/contact`; draft legal pages driven by `src/lib/site-config.ts`.
- Contact form with Zod validation, honeypot, in-memory rate limiting and delivery through
  `CONTACT_WEBHOOK_URL` or a `mailto:` fallback.
- Open Graph and Twitter metadata on every public page through `src/lib/seo.ts`, a default
  `opengraph-image`, `robots.txt` and `sitemap.xml`.
- Placeholder monogram logo (`public/logo.svg`) and favicon (`src/app/icon.svg`).
- `/api/health` liveness route.
- Vitest unit tests, Playwright end-to-end specs, ESLint, Prettier, Husky, commitlint,
  knip, Docker Compose for local PostgreSQL, and GitHub Actions for CI, deployment and
  dependency review.
- `DEPLOYMENT.md` deployment guide.

### Security

- Contact form rejects honeypot submissions and rate-limits per client address.
