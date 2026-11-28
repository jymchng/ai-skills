# Webapp Template

A production-shaped starting point for multi-tenant Next.js applications: App Router, typed
end-to-end, PostgreSQL with Drizzle migrations, Better Auth sign-in, Stripe billing, Sentry error
tracking, and a test and CI setup strict enough that "it works locally" is a meaningful claim.

The template is not a demo. Every file here is the configuration a real project needs on day one —
pinned toolchain, coverage floor, commit hooks, dependency policy, and a release pipeline that
applies migrations before it ships code. Delete what you do not use, but start by reading
[Architecture](#architecture) and [Continuous integration](#continuous-integration).

<!--
Status badges live here rather than at the top so the template never ships a broken image. Replace
<owner>/<repo> and remove the comment markers once the repository exists.

[![CI](https://github.com/<owner>/<repo>/actions/workflows/ci.yml/badge.svg)](https://github.com/<owner>/<repo>/actions/workflows/ci.yml)
[![Deploy](https://github.com/<owner>/<repo>/actions/workflows/deploy.yml/badge.svg)](https://github.com/<owner>/<repo>/actions/workflows/deploy.yml)
[![codecov](https://codecov.io/gh/<owner>/<repo>/graph/badge.svg)](https://codecov.io/gh/<owner>/<repo>)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
-->

---

## Contents

- [What is included](#what-is-included)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Architecture](#architecture)
- [Testing](#testing)
- [Code quality](#code-quality)
- [Continuous integration](#continuous-integration)
- [Deployment](#deployment)
- [Dependency policy](#dependency-policy)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [License](#license)

## What is included

| Concern            | Choice                                                        | Notes                                                                         |
| ------------------ | ------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Framework          | Next.js 15.5 (App Router, React 19, Server Components)        | Route handlers for the API surface, Server Actions for mutations              |
| Language           | TypeScript 5.9 in `strict` mode, no `any` in application code | Path alias `@/*` → `src/*`                                                    |
| Runtime            | Node.js 22 LTS (`engines.node >= 22.12.0`), pnpm 11.15.0      | The pnpm version is pinned via `packageManager`; Corepack and CI both obey it |
| Database           | PostgreSQL 16 via Drizzle ORM 0.45 + Drizzle Kit 0.31         | SQL migrations committed under `src/db/migrations`                            |
| Authentication     | Better Auth 1.7 with 16 optional OAuth providers              | Sessions are read on the server; nothing sensitive reaches the client         |
| Billing            | Stripe 23 subscriptions (`pro`, `enterprise`)                 | Price IDs come from the environment, never from literals                      |
| Server state       | TanStack Query 5                                              | `src/lib/query-keys.ts` is the single source of query keys                    |
| Validation         | Zod 4                                                         | One schema serves forms (`react-hook-form`), route handlers and env           |
| UI                 | Tailwind CSS 3.4 + shadcn/ui (`new-york`), Radix primitives   | Styling lives in `src/components`; no CSS-in-JS                               |
| Component workshop | Storybook 10.6                                                | Stories sit next to components; a11y addon is on                              |
| Testing            | Vitest 3 + Testing Library, Playwright 1.65, MSW              | Unit, integration and end-to-end layers; 81 % coverage floor                  |
| Observability      | Sentry 11 (server, edge and client)                           | Instrumentation files at the `src` root; release tagging via env              |
| Tooling            | ESLint 9 flat config, Prettier 3, Knip 6, commitlint, husky   | Fast hooks locally, slow checks in CI                                         |
| CI/CD              | GitHub Actions, Codecov, Dependabot, dependency review        | Every action pinned to a commit SHA                                           |

## Requirements

| Tool          | Version    | Why                                                                       |
| ------------- | ---------- | ------------------------------------------------------------------------- |
| Node.js       | >= 22.12   | `engines` in `package.json`; older 22.x releases lack required APIs       |
| pnpm          | >= 11.0    | The lockfile format and workspace config assume pnpm 11                   |
| Docker        | any recent | Only used to run PostgreSQL 16 locally via `docker-compose.yml`           |
| PostgreSQL 16 | 16.x       | Managed database in production; the local container pins the same version |

`pnpm` is declared in `package.json` under `packageManager`, so `corepack enable` is enough to get
the exact version the template was built against.

## Quick start

```bash
# 1. Get the code
pnpm dlx degit <owner>/<repo> my-app   # or: git clone <repo> my-app && cd my-app

# 2. Install dependencies (also installs the husky hooks via `prepare`)
pnpm install

# 3. Create your environment file and fill in the values
cp .env.example .env

# 4. Start PostgreSQL 16 (creates the `webapp` and `webapp_test` databases)
docker compose up -d

# 5. Apply migrations and seed development data
pnpm db:migrate
pnpm db:seed

# 6. Run the app
pnpm dev            # http://localhost:3000
```

Two optional extras before you start writing code:

```bash
pnpm storybook      # component workshop on http://localhost:6006
pnpm test:e2e:ui    # Playwright in watch mode
```

The first `pnpm install` writes `pnpm-lock.yaml`. **Commit it.** CI installs with
`--frozen-lockfile`, so an uncommitted lockfile turns the pipeline red on the first push.

## Environment variables

`.env.example` is the source of truth: every variable the application reads is declared there, and
`src/lib/env.ts` validates the file at boot with Zod, so a missing secret fails immediately with a
readable message instead of a `undefined is not a function` deep inside a request.

Read configuration only through `src/lib/env.ts`. Never touch `process.env` in application code —
that module is the one place that knows which variables are public, which are secrets, and which
are optional.

### Core

| Variable              | Required | Description                                                                  |
| --------------------- | -------- | ---------------------------------------------------------------------------- |
| `NODE_ENV`            | yes      | `development`, `test` or `production`                                        |
| `NEXT_PUBLIC_APP_URL` | yes      | Canonical origin, e.g. `http://localhost:3000`. Used in emails and redirects |
| `DATABASE_URL`        | yes      | PostgreSQL connection string for the application database                    |
| `TEST_DATABASE_URL`   | yes      | Separate database used by tests; never point it at development data          |
| `BETTER_AUTH_SECRET`  | yes      | Signing secret for sessions. Generate with `openssl rand -base64 32`         |
| `BETTER_AUTH_URL`     | yes      | Origin Better Auth builds callback URLs from; usually equal to the app URL   |

### Billing

| Variable                  | Required | Description                                                |
| ------------------------- | -------- | ---------------------------------------------------------- |
| `STRIPE_SECRET_KEY`       | optional | Enables checkout and the billing portal                    |
| `STRIPE_WEBHOOK_SECRET`   | optional | Verifies webhook signatures; required once webhooks are on |
| `STRIPE_PRICE_PRO`        | optional | Stripe price ID for the `pro` plan                         |
| `STRIPE_PRICE_ENTERPRISE` | optional | Stripe price ID for the `enterprise` plan                  |

Billing is optional: without these four values the app runs as a single-tier product and the
billing routes are switched off. Setting them enables subscriptions.

### Error tracking

| Variable                                                             | Required | Description                                                 |
| -------------------------------------------------------------------- | -------- | ----------------------------------------------------------- |
| `SENTRY_DSN`                                                         | optional | Server and edge DSN                                         |
| `NEXT_PUBLIC_SENTRY_DSN`                                             | optional | Browser DSN; deliberately a separate variable               |
| `SENTRY_AUTH_TOKEN`                                                  | optional | Build-time token for source-map upload and release creation |
| `SENTRY_ORG`, `SENTRY_PROJECT`                                       | optional | Target for uploads                                          |
| `SENTRY_RELEASE`                                                     | optional | Release name; set it to the commit SHA in deployment        |
| `SENTRY_TRACES_SAMPLE_RATE`, `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` | optional | Performance sample rate between `0` and `1`                 |

Without a DSN, Sentry's SDK is a no-op — errors still log to the console, and CI builds stay green
because they simply skip release creation.

### Sign-in providers

Every provider is optional and independent; enable one by setting its pair. The callback URL is
`${NEXT_PUBLIC_APP_URL}/api/auth/callback/<provider>`.

| Provider  | Variables                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------- |
| Google    | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                                     |
| GitHub    | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`                                                     |
| GitLab    | `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET`                                                     |
| Microsoft | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID`                        |
| Apple     | `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` |
| Facebook  | `FACEBOOK_CLIENT_ID`, `FACEBOOK_CLIENT_SECRET`                                                 |
| Twitter   | `TWITTER_CLIENT_ID`, `TWITTER_CLIENT_SECRET`                                                   |
| LinkedIn  | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`                                                 |
| Discord   | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`                                                   |
| Slack     | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`                                                       |
| Twitch    | `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`                                                     |
| Reddit    | `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`                                                     |
| Spotify   | `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`                                                   |
| Notion    | `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET`                                                     |
| Dropbox   | `DROPBOX_CLIENT_ID`, `DROPBOX_CLIENT_SECRET`                                                   |
| Atlassian | `ATLASSIAN_CLIENT_ID`, `ATLASSIAN_CLIENT_SECRET`                                               |

### Escape hatch

`SKIP_ENV_VALIDATION` bypasses the Zod boot check. It exists for container builds and CI jobs that
compile the app without secrets (this repository's own build job uses placeholder values instead).
Never set it in production.

## Scripts

| Script                 | What it does                                                            |
| ---------------------- | ----------------------------------------------------------------------- |
| `pnpm dev`             | Next.js dev server on port 3000                                         |
| `pnpm build`           | Production build                                                        |
| `pnpm start`           | Serve the production build                                              |
| `pnpm preview`         | `build` then `start`                                                    |
| `pnpm lint`            | ESLint over the whole repository                                        |
| `pnpm lint:fix`        | ESLint with autofix                                                     |
| `pnpm format`          | Prettier write                                                          |
| `pnpm format:check`    | Prettier check (the CI gate)                                            |
| `pnpm typecheck`       | `tsc --noEmit`                                                          |
| `pnpm test`            | Vitest, single run                                                      |
| `pnpm test:watch`      | Vitest in watch mode                                                    |
| `pnpm test:coverage`   | Vitest with coverage; enforces the 81 % floor in `vitest.config.ts`     |
| `pnpm test:e2e`        | Playwright end-to-end suite from `e2e/`                                 |
| `pnpm test:e2e:ui`     | Playwright UI mode                                                      |
| `pnpm db:generate`     | Generate a migration from schema changes                                |
| `pnpm db:migrate`      | Apply pending migrations                                                |
| `pnpm db:push`         | Push the schema without a migration file (prototyping only)             |
| `pnpm db:studio`       | Drizzle Studio                                                          |
| `pnpm db:seed`         | Seed development data (`src/db/seed.ts`)                                |
| `pnpm db:drop`         | Drop a migration (development only)                                     |
| `pnpm check`           | `format:check` + `lint` + `typecheck` + `test:coverage` — the full gate |
| `pnpm check:fix`       | `format` + `lint:fix` + `typecheck`                                     |
| `pnpm knip`            | Find unused files, exports and dependencies                             |
| `pnpm analyze`         | Build with the bundle analyzer                                          |
| `pnpm storybook`       | Storybook dev server on port 6006                                       |
| `pnpm build-storybook` | Static Storybook build                                                  |
| `pnpm deps:check`      | List outdated packages                                                  |
| `pnpm deps:update`     | Interactive upgrade of every package                                    |
| `pnpm clean`           | Remove build and cache directories                                      |
| `pnpm prepare`         | Husky lifecycle hook: install the Git hooks (runs on `pnpm install`)    |

Every `pnpm <name>` above is a real entry in `package.json` `scripts`. The only other `pnpm`
commands used in this documentation are pnpm's own built-ins — `pnpm install`, `pnpm exec`,
`pnpm dlx` and `pnpm version` — which need no script.

## Project structure

```
.
├── .github/
│   ├── dependabot.yml              # grouped weekly dependency updates
│   └── workflows/
│       ├── ci.yml                  # lint, types, tests, build, e2e
│       ├── deploy.yml              # migrations then release, gated by an environment
│       └── dependency-review.yml   # blocks vulnerable or badly licensed additions
├── .husky/                         # pre-commit (lint-staged), pre-push (types + tests), commit-msg
├── .storybook/                     # Storybook configuration
├── docker/
│   └── init-test-db.sql            # creates `webapp_test` next to `webapp`
├── docker-compose.yml              # PostgreSQL 16 for local development
├── e2e/                            # Playwright specs: auth, projects, tenant isolation
├── src/
│   ├── app/                        # App Router: route groups, layouts, pages, handlers
│   ├── components/                 # React components; `ui/` holds shadcn/ui primitives
│   ├── db/                         # Drizzle schema/, client, migrations/, seed
│   ├── lib/                        # env validation, query client/keys, utils
│   ├── styles/                     # global CSS and Tailwind layers
│   ├── test/                       # MSW server and request handlers for tests
│   ├── types/                      # shared types
│   ├── instrumentation.ts          # Sentry server/edge instrumentation
│   └── instrumentation-client.ts   # Sentry browser instrumentation
├── tests/
│   └── setup.ts                    # Vitest setup: Testing Library matchers, MSW lifecycle
├── .env.example                    # every variable the app reads, documented
├── components.json                 # shadcn/ui generator configuration
├── eslint.config.mjs               # flat config, type-aware rules
├── knip.json                       # entry points for the unused-code report
├── next.config.ts                  # Next.js + Sentry integration
├── playwright.config.ts            # chromium and mobile projects, CI web server
├── prettier.config.mjs             # formatting and Tailwind class sorting
├── renovate.json                   # alternative to Dependabot; enable one, not both
├── sentry.edge.config.ts           # edge runtime initialisation
├── sentry.server.config.ts         # server runtime initialisation
├── tsconfig.json                   # strict TypeScript, `@/*` alias
└── vitest.config.ts                # jsdom environment, coverage thresholds
```

`src/app` holds routing and composition; `src/components` holds presentation; `src/db` owns every SQL
statement; `src/lib` holds code that is neither. If a feature needs more than those four places, that
is a signal to reconsider the design, not to add a directory.

## Architecture

**Server first.** Data is read in Server Components and written through Server Actions or route
handlers. A Client Component is the exception, marked with `"use client"` at the leaf that actually
needs state, not at the page.

**One place per concern.**

| Layer            | Location         | Rule                                                                 |
| ---------------- | ---------------- | -------------------------------------------------------------------- |
| Routing          | `src/app`        | Layouts, pages, `route.ts` handlers; no business logic               |
| Presentation     | `src/components` | No data fetching; props in, markup out. `ui/` is generated shadcn/ui |
| Data access      | `src/db`         | The only place that imports `drizzle-orm` for queries                |
| Configuration    | `src/lib/env.ts` | The only place that reads `process.env`                              |
| Shared utilities | `src/lib`        | Pure helpers, `cn()` from `src/lib/utils.ts`, query keys             |

**Multi-tenancy.** The tenant is an organisation. Every tenant-owned table carries an
`organisationId`, the dashboard routes live under `[orgSlug]`, and the slug is resolved to an
organisation the signed-in user belongs to before any query runs. Scoping happens once, in the
data-access layer, rather than at each call site, so a forgotten `where` cannot leak another
organisation's rows. `e2e/tenant-isolation.spec.ts` exists to keep that promise honest — treat a
failure there as a security bug, not a flaky test.

**Data model.** `src/db/schema` is split by concern: `auth.ts` (users, sessions, accounts from Better
Auth), `organisations.ts` (tenants and membership), `billing.ts` (subscriptions tied to an
organisation) and `projects.ts` (the example tenant-owned resource). `src/db/migrations` is generated
from those files — never written by hand.

**Authentication.** Better Auth owns sessions, account linking and the OAuth callbacks under
`/api/auth/*`. Server code reads the session from the request; only the user id, display name and
avatar are ever exposed to the browser.

**Billing.** Stripe Checkout and the billing portal are driven by the price IDs in the environment,
so environments differ by configuration rather than by code. Webhooks verify the signature with
`STRIPE_WEBHOOK_SECRET` and are the only writer of subscription state; never trust a client-reported
plan.

**Errors and performance.** `sentry.server.config.ts` and `sentry.edge.config.ts` initialise the
server and edge runtimes, `src/instrumentation-client.ts` initialises the browser, and
`src/instrumentation.ts` wires them into Next.js. Without a DSN the SDK is a no-op rather than a
crash.

## Testing

Three layers, each answering a different question.

| Layer       | Tool                     | Location                                  | Answers                                 |
| ----------- | ------------------------ | ----------------------------------------- | --------------------------------------- |
| Unit        | Vitest + Testing Library | `src/**/*.test.ts(x)`                     | Does this function or component behave? |
| Integration | Vitest + MSW             | `src/**/*.test.ts(x)` with mocked network | Do the pieces agree on a contract?      |
| End-to-end  | Playwright               | `e2e/*.spec.ts`                           | Can a real user complete the journey?   |

```bash
pnpm test             # fast loop
pnpm test:coverage    # what CI runs; fails below 81 %
pnpm test:e2e         # real browser, needs a database and a build
```

**The coverage floor is 81 %** for lines, functions, branches and statements, enforced by
`vitest.config.ts` and not by CI. Raise it as the codebase matures; do not lower it to land a
feature. Coverage is a floor, not a goal: `e2e/tenant-isolation.spec.ts` protects invariants that no
percentage can express.

Playwright runs `pnpm dev` locally and `pnpm start` in CI, so an end-to-end run in CI proves the
production build works, not just the dev server.

## Code quality

| Tool        | Command       | Purpose                                                               |
| ----------- | ------------- | --------------------------------------------------------------------- |
| ESLint 9    | `pnpm lint`   | Flat config: type-aware rules, Next.js, import and `jsx-a11y` plugins |
| Prettier 3  | `pnpm format` | One formatting style; Tailwind classes sorted inside `cn()`/`cva()`   |
| Knip 6      | `pnpm knip`   | Unused files, exports and dependencies                                |
| commitlint  | `git commit`  | Conventional Commits, enforced by the `commit-msg` hook               |
| lint-staged | `git commit`  | ESLint `--fix` and Prettier on staged files only                      |

**Hooks are deliberately split by cost.** `pre-commit` runs `lint-staged` (sub-second on a normal
change). `pre-push` runs `pnpm typecheck && pnpm test`. Anything slower — coverage, the build,
Playwright — belongs to CI. A hook that takes a minute gets bypassed with `--no-verify`, and a
bypassed hook protects nothing.

Commit messages follow Conventional Commits: `feat:`, `fix:`, `chore:`, `ci:`, `docs:`, `refactor:`,
`test:`, `perf:`, `build:`. Breaking changes use `!` and a `BREAKING CHANGE:` footer. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the full workflow.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`, in four parallel jobs:

| Job       | Runs                                                                            | Fails when                                |
| --------- | ------------------------------------------------------------------------------- | ----------------------------------------- |
| `quality` | `format:check`, `lint`, `typecheck`, `knip`                                     | any check reports a problem               |
| `unit`    | PostgreSQL 16 service, `test:coverage`, uploads `coverage/`, reports to Codecov | a test fails or coverage drops below 81 % |
| `build`   | PostgreSQL 16 service, migrations, `next build` with placeholder values         | the production build breaks               |
| `e2e`     | PostgreSQL 16 service, migrations, seed, Playwright (chromium)                  | a user journey regresses                  |

Notes that save time later:

- Jobs run the same commands as `pnpm check` parts, so a green pipeline means the local gate is
  green too. There is no hidden CI-only path.
- CI installs with `--frozen-lockfile`; a lockfile that is out of date with `package.json` fails the
  pipeline instead of silently resolving different versions.
- The `build` job passes placeholder values that mirror `.env.example`. No real secret is ever
  available to a pull request from a fork.
- `SENTRY_AUTH_TOKEN` is absent in CI on purpose: source maps are uploaded from the deployment
  environment, so forks do not need a secret to compile.
- Pull requests cancel superseded runs; `main` runs never cancel, because the badge must describe
  the head of the branch.

### Required checks

Protect `main` with, at minimum, these required status checks: `quality`, `unit`, `build`, `e2e`
(the job ids in `ci.yml`, which is why those jobs have no display name) and `Review dependency
changes`. Require a pull request, one approval, and a linear history.

### Deploy pipeline

`.github/workflows/deploy.yml` runs on `v*.*.*` tags or by hand (`workflow_dispatch`, with a
`confirm` input). Jobs run strictly in order: `preflight` → `migrate` → `deploy`.

1. **preflight** repeats typecheck and the coverage suite, so a tag cannot bypass the gate.
2. **migrate** applies `pnpm db:migrate` against the production `DATABASE_URL`. A repository-wide
   concurrency group (`production-migrations`) means two releases can never interleave schema
   changes, and `pg_isready` fails the job in seconds if the database is unreachable.
3. **deploy** ships the build and smoke-tests the resulting URL; a release that returns an error is
   reported as a failed deployment rather than a success.

Both `migrate` and `deploy` target the protected `production` environment (`url` comes from the
`NEXT_PUBLIC_APP_URL` variable), so required reviewers are what actually gate a release.

## Deployment

The pipeline deploys the repository to Vercel (`vercel deploy --prod`, CLI pinned). Vercel builds the
commit remotely, which means runtime configuration lives in the Vercel project settings rather than
in this repository.

Configure once:

| Kind     | Name                                                 | Used by                           |
| -------- | ---------------------------------------------------- | --------------------------------- |
| Secret   | `DATABASE_URL`                                       | `migrate` job                     |
| Secret   | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | `deploy` job                      |
| Secret   | `CODECOV_TOKEN`                                      | `unit` job (private repositories) |
| Variable | `NEXT_PUBLIC_APP_URL`                                | environment URL and smoke test    |

In the Vercel project, set every required variable from `.env.example` (`DATABASE_URL`,
`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL`) plus whichever optional groups you
use. Preview deployments need their own `BETTER_AUTH_URL` if you want OAuth to work there.

Deploying somewhere else? Keep the shape and replace the last job: build the artefact, run
`pnpm db:migrate` first, deploy second, smoke-test third. That order is the part worth preserving.

## Dependency policy

- **Dependabot** (`.github/dependabot.yml`) opens one grouped pull request per ecosystem per week —
  npm, GitHub Actions and Docker. Patch and minor updates arrive together; majors arrive alone,
  because a framework major needs a migration branch, not a Monday morning review.
- **Dependency review** (`.github/workflows/dependency-review.yml`) runs on every pull request and
  fails it when the lockfile introduces a vulnerability of `high` or above in runtime dependencies,
  or a package under a copyleft licence (`AGPL-3.0`, `SSPL-1.0`) that a template cannot safely
  redistribute.
- **GitHub Actions are pinned to commit SHAs** with the tag in a trailing comment. Dependabot
  updates the SHA and the comment together, so pins never rot silently.
- Toolchain majors (`next`, `react`, `typescript`, `eslint`, `vitest`, `postgres`) are ignored by
  Dependabot on purpose. Upgrade them deliberately, in a branch, with the config in front of you.
- `renovate.json` is present as an alternative. Use one bot, not both: if you install the Renovate
  app, set `enabled: false` on the `npm` entry in `.github/dependabot.yml`, otherwise every upgrade
  arrives twice.

## Security

- Secrets live in `.env` locally and in the platform's secret store in production. `.env` is
  git-ignored; `.env.example` documents every variable with a placeholder and nothing else.
- Environment variables are validated at boot, so a missing secret fails fast and loudly rather than
  at the moment a user signs in.
- Only `NEXT_PUBLIC_*` values reach the browser. Never place a secret behind that prefix.
- Tenant scoping happens in the data-access layer, and `e2e/tenant-isolation.spec.ts` guards it.
- Stripe webhook signatures are verified before any subscription state changes.
- Session cookies are `httpOnly` and `sameSite=lax`, and `secure` outside development — check this
  whenever you change a cookie or session setting.

Found a vulnerability? Please report it privately to the maintainers instead of opening a public
issue, and include reproduction steps. We aim to acknowledge within two working days.

## Troubleshooting

| Symptom                                   | Cause and fix                                                                                                         |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `Invalid environment variables` at boot   | A variable in `.env.example` is missing from `.env`. The error names the field and the expected type.                 |
| `ERR_PNPM_NO_LOCKFILE` in CI              | `pnpm-lock.yaml` is not committed. Run `pnpm install` and commit the lockfile.                                        |
| `connect ECONNREFUSED 127.0.0.1:5432`     | PostgreSQL is not running: `docker compose up -d`, then check `docker compose ps`.                                    |
| `database "webapp_test" does not exist`   | The container was created before `docker/init-test-db.sql` existed: `docker compose down -v && docker compose up -d`. |
| Playwright: `Executable doesn't exist`    | Browsers are not installed: `pnpm exec playwright install chromium`.                                                  |
| Playwright passes locally but fails in CI | CI serves the production build. Run `pnpm build && CI=1 pnpm test:e2e` before pushing.                                |
| Coverage fails at 81 %                    | Add tests, or remove dead code (`pnpm knip`). Do not edit the threshold.                                              |
| `knip` reports an export you know is used | The file is not reachable from an entry point in `knip.json`. Add the entry rather than an ignore comment.            |
| Storybook cannot resolve `@/`             | The alias is read from `tsconfig.json`; restart Storybook after editing `paths`.                                      |
| Husky hooks do not run                    | `pnpm install` was skipped, so `prepare` never ran: `pnpm exec husky`.                                                |

## Further reading

The decisions behind the defaults, the alternatives that were rejected, and the trade-offs are
documented outside this file so this README can stay a getting-started guide:

| Document                                                 | Read it when                                                                      |
| -------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [architecture.md](../references/architecture.md)         | You are adding a feature and need to know which layer owns what.                  |
| [tooling.md](../references/tooling.md)                   | A script, ESLint rule, hook or Knip entry is in your way.                         |
| [database.md](../references/database.md)                 | You are changing the schema, writing a query or reasoning about tenant isolation. |
| [testing.md](../references/testing.md)                   | You are writing a test and need to know which layer it belongs in.                |
| [security.md](../references/security.md)                 | Secrets, headers, authorisation or anything that touches credentials.             |
| [deployment.md](../references/deployment.md)             | You are shipping, setting environment variables or rolling back.                  |
| [monorepo.md](../references/monorepo.md)                 | You are extracting a package or this app becomes one of several.                  |
| [auth.md](../references/auth.md)                         | Sign-in, sessions, roles, or replacing the auth provider.                         |
| [state-management.md](../references/state-management.md) | You are deciding where a piece of state should live.                              |
| [billing.md](../references/billing.md)                   | Subscriptions, Checkout, the billing portal or the Stripe webhook.                |
| [observability.md](../references/observability.md)       | Errors are not reaching you, or you are adding logging and alerts.                |

Each document states the choice, why it was made, and what it costs — including the alternatives
(Prisma/Kysely, Auth.js/Clerk/Supabase, Zustand/Redux, Biome, Bun, non-Vercel platforms) so you can
disagree with the default deliberately rather than by accident.

## Contributing

Development setup, commit conventions, branch strategy and the review checklist live in
[CONTRIBUTING.md](CONTRIBUTING.md). Everyone participating is expected to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © the template authors. Replace the copyright line with your own when you start a
project from this template.
