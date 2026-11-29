# webapp-project

A Claude Code skill for building production-shaped Next.js web applications. It ships a
complete, opinionated project template — App Router, TypeScript, Tailwind CSS, shadcn/ui,
Drizzle ORM on PostgreSQL, Better Auth with 16 OAuth providers, multi-tenant authorisation,
Vitest, Playwright, ESLint, Prettier, Husky, commitlint, knip, Docker Compose and GitHub
Actions — plus nineteen references that explain the reasoning behind each layer, including a
dedicated, data-driven architecture for configurable subscription plans and billing
durations, first-class user tagging, plan entitlements, server-generated invoice PDFs, and
the transactional email, background-job, rate-limiting and audit-logging infrastructure the
bundled template does not ship.

The skill is deliberately narrow: it builds a new application from this template, or
extends an application that already follows it. It is not a general Next.js advice manual
and it does not silently substitute another stack.

## 1. Requirements

| Requirement | Why |
|---|---|
| Claude Code (or any agent runtime that discovers `SKILL.md`) | The skill is discovered from `webapp-project/SKILL.md`; there is no runtime code to install. |
| Node.js `>=22.12.0` | Pinned in `template/package.json` under `engines`; the toolchain (Next 15, Vitest 3, ESLint 9) assumes it. |
| pnpm `>=11.0.0` (`packageManager: pnpm@11.15.0`) | The template's scripts, workspace file and hooks all call pnpm; npm and yarn rewrite the lockfile and break the hooks. |
| PostgreSQL 15+ | Provided for local development by `template/docker-compose.yml`; `DATABASE_URL` and `TEST_DATABASE_URL` point at it. |
| Docker (or a local PostgreSQL) | Optional but strongly recommended: the compose file starts the database the migrations and tests expect. |
| OAuth credentials, if sign-in with a third-party provider is required | Every provider in `.env.example` is disabled until its client id and secret are supplied. |
| Playwright browsers (`pnpm exec playwright install`) | Required only for `pnpm test:e2e`; the unit suite does not need them. |

## 2. Install

Copy the skill directory into your agent's skills location, or keep it in the repository
and point the agent at it:

```bash
# user-level skills
cp -R webapp-project ~/.claude/skills/

# or project-level, committed alongside the code
mkdir -p .claude/skills && cp -R webapp-project .claude/skills/
```

Nothing is installed for the skill itself. Dependencies for the *generated* project are
installed inside that project:

```bash
cd my-app && pnpm install
```

## 3. Invocation

```
/webapp-project build a multi-tenant invoicing app for small agencies
```

Or, without slash commands, ask in plain language — the description triggers on building a
web app, starting a Next.js project, adding authentication, OAuth, sessions, roles or
tenant isolation, changing a Drizzle schema or migration, adding a protected route or
server action, adding or changing subscription plans, billing periods, user tags or
feature entitlements, adding downloadable invoices, setting up Vitest/Playwright/
ESLint/Husky/CI, or deploying a Next.js app. See "When not to use this skill" in
`SKILL.md` for the cases the skill declines.

## 4. Quick start (what the agent runs, and what you get)

```bash
cp -R template/. ./my-app/
cd my-app
cp .env.example .env.local
pnpm install
docker compose up -d db
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Within one session the agent should leave you with a running app, a schema that migrates
from scratch, at least one tested user journey, and a green `pnpm check`.

## 5. What it produces

The template is the deliverable. Every path below exists in `template/`; the generated
project's own `README.md` and `CONTRIBUTING.md` describe day-to-day use.

| Path | Purpose |
|---|---|
| `template/package.json` | Pinned `engines` (Node `>=22.12.0`, pnpm `>=11.0.0`), `packageManager: pnpm@11.15.0`, and the full dependency set. |
| `template/pnpm-workspace.yaml` | Workspace root, so the project can grow into a monorepo. |
| `template/tsconfig.json` | Strict TypeScript (including `exactOptionalPropertyTypes` and `noUnusedLocals`) with the `@/*` path alias. |
| `template/next.config.ts` | Security headers, image and build configuration, bundle-analyzer hook. |
| `template/postcss.config.mjs`, `template/tailwind.config.ts` | Tailwind CSS pipeline and design tokens. |
| `template/eslint.config.mjs` | Flat ESLint config for Next.js, TypeScript, import order and testing rules. |
| `template/prettier.config.mjs`, `template/.prettierignore` | Formatting rules and ignore list. |
| `template/.npmrc`, `template/.gitignore` | pnpm behaviour pins; ignores build output, coverage, `.env*.local`. |
| `template/.env.example` | The authoritative environment surface, including 16 OAuth providers. |
| `template/components.json` | shadcn/ui generator configuration. |
| `template/drizzle.config.ts` | Schema path, migrations directory and dialect for `drizzle-kit`. |
| `template/vitest.config.ts` | jsdom + node projects, shared `tests/setup.ts`, and coverage thresholds set at the measured baseline. |
| `template/playwright.config.ts` | `./e2e` test directory, desktop and mobile projects, a global setup that seeds signed-in storage state, `webServer` bootstrap. |
| `template/commitlint.config.ts`, `template/.lintstagedrc.json` | Conventional commits and staged-file commands. |
| `template/.husky/pre-commit` | `lint-staged`: ESLint `--max-warnings=0` plus Prettier on staged files. |
| `template/.husky/commit-msg` | commitlint against the conventional config. |
| `template/.husky/pre-push` | `pnpm typecheck` and `pnpm test` before anything leaves the machine. |
| `template/docker-compose.yml`, `template/docker/init-test-db.sql` | Local PostgreSQL 16 service and the test-database bootstrap script. |
| `template/knip.json`, `template/renovate.json`, `template/.github/dependabot.yml` | Unused-code detection, dependency updates. |
| `template/README.md`, `template/CONTRIBUTING.md`, `template/CODE_OF_CONDUCT.md`, `template/LICENSE` | Onboarding, contribution workflow, conduct policy and licence. |
| `template/.github/workflows/ci.yml` | `quality` (format check, lint, typecheck, knip), `unit` (a real Postgres service, migrations, coverage) jobs. |
| `template/.github/workflows/deploy.yml` | Release pipeline on `v*.*.*` tags or a confirmed manual dispatch. |
| `template/.github/workflows/dependency-review.yml` | Blocks vulnerable or unlicensed dependency changes in pull requests. |
| `template/.storybook/main.ts`, `template/.storybook/preview.ts` | Storybook configuration for component work. |
| `template/sentry.server.config.ts`, `template/sentry.edge.config.ts` | Error reporting for the Node and edge runtimes. |
| `template/tests/setup.ts` | Global Vitest setup: jsdom polyfills (`matchMedia`, `ResizeObserver`, pointer capture), Testing Library matchers and MSW lifecycle. |
| `template/e2e/auth.spec.ts`, `template/e2e/projects.spec.ts`, `template/e2e/tenant-isolation.spec.ts` | End-to-end journeys, including cross-tenant access attempts. |
| `template/src/app/layout.tsx`, `template/src/app/page.tsx` | Root layout (providers, fonts, metadata) and landing page. |
| `template/src/app/(marketing)/{terms-of-service,privacy-policy,info,contact}/page.tsx`, `template/src/components/layout/site-footer.tsx` | Footer-linked public pages (draft legal text driven by `src/lib/site-config.ts`) and the contact form. |
| `template/src/lib/seo.ts`, `template/src/app/{opengraph-image,twitter-image}.tsx`, `robots.ts`, `sitemap.ts` | Shared Open Graph/Twitter/canonical metadata helper, default share image, robots and sitemap. |
| `template/public/logo.svg`, `template/src/app/icon.svg` | Placeholder monogram logo and favicon (replace before launch). |
| `template/DEPLOYMENT.md`, `template/CHANGELOG.md` | Deployment guide (env vars, migrations, callbacks, verification, rollback, logo replacement) and Keep-a-Changelog log. |
| `template/src/app/error.tsx`, `loading.tsx`, `not-found.tsx` | Segment-level error, loading and 404 boundaries. |
| `template/src/app/(auth)/sign-in/page.tsx`, `sign-up/page.tsx` | Sign-in and registration routes. |
| `template/src/app/dashboard/page.tsx` | Workspace picker: resolves the signed-in user's organisations and redirects straight through when there is exactly one. |
| `template/src/app/(dashboard)/[orgSlug]/page.tsx` and its `projects/`, `billing/`, `settings/` sub-routes | Tenant-scoped dashboard: overview, project list and creation, billing, settings. |
| `template/src/app/api/auth/[...all]/route.ts` | Better Auth request handler. |
| `template/src/app/api/organisations/[orgSlug]/projects/route.ts` | REST endpoint for the project slice, alongside the equivalent Server Action. |
| `template/src/app/api/stripe/checkout/route.ts`, `stripe/webhook/route.ts` | Checkout session creation and the signature-verified subscription webhook. |
| `template/src/lib/env.ts` | Zod-validated environment schema shared by server and client. |
| `template/src/lib/query-keys.ts`, `template/src/lib/query-client.ts`, `template/src/lib/utils.ts` | Query-key factory, client/server query-client factories and a class-name helper. |
| `template/src/lib/schemas/project.ts` | Zod request/response contracts for the project slice. |
| `template/src/server/auth/providers.ts`, `providers.meta.ts` | Better Auth provider registry for the 16 providers in `.env.example`, split into a server-only half and a client-safe catalogue. |
| `template/src/server/auth/authorisation.ts`, `permissions.ts`, `organisation-access.ts` | Named permissions, a client-safe permission facade, and tenant-scoped access checks. |
| `template/src/server/auth/session.ts`, `client.ts` | Request-scoped session helpers and the browser auth client. |
| `template/src/server/actions/projects.ts`, `billing.ts` | Server actions with Zod validation and revalidation. |
| `template/src/server/services/projects.ts`, `organisations.ts` | The tenant-scoped, soft-delete-aware data-access layer every route and action calls through. |
| `template/src/server/billing/webhook.ts`, `stripe.ts`, `plans.ts`, `provider.ts`, `index.ts` | Subscription state machine, Stripe adapter, plan catalogue, provider interface and the composed public API. |
| `template/src/db/schema/index.ts` | Schema barrel re-exported by `drizzle.config.ts` (`auth`, `organisations`, `projects`, `billing`). |
| `template/src/db/migrations/0000_init.sql`, `0001_invitations_and_auth_columns.sql` | Baseline migration plus the follow-up that adds Better Auth's invitations table and the columns its plugins write. |
| `template/src/db/index.ts`, `relations.ts`, `seed.ts`, `test-client.ts` | Connection, Drizzle relations, demo data and a disposable test-database client. |
| `template/src/components/ui`, `shared`, `auth`, `layout`, `billing`, `projects` | shadcn/ui primitives and the composed component groups. |
| `template/src/test/msw/handlers.ts`, `server.ts` | MSW handlers and server used by component and integration tests. |
| `template/src/types/index.ts`, `template/src/styles/globals.css` | Shared type declarations and global styles. |
| `template/src/instrumentation.ts`, `instrumentation-client.ts` | OpenTelemetry/Sentry hooks for the server and client runtimes. |

The skill itself adds `webapp-project/SKILL.md` (the workflow) and nineteen files under
`references/`: `architecture.md`, `tooling.md`, `database.md`, `testing.md`, `security.md`,
`deployment.md`, `monorepo.md`, `state-management.md`, `auth.md`, `auth-oauth-providers.md`,
`billing.md`, `observability.md`, `subscriptions-and-tagging.md`, `invoicing.md`, `email.md`,
`background-jobs.md`, `rate-limiting.md`, `audit-logging.md` and `legal-and-seo.md`.

## 6. Capabilities

- **Scaffolding** — copy the template into an empty repository and get a project that
  builds, lints, type-checks and tests on the first commit.
- **Data modelling** — Drizzle schemas, generated migrations, seeds and indexes, with a
  review step on the emitted SQL.
- **Authentication and tenancy** — Better Auth with database sessions, 16 OAuth providers,
  organisation membership, named permissions and guards that fail closed.
- **Application surface** — Server Components by default, server actions and route
  handlers for mutations, Zod validation, shadcn/ui primitives, centralised query keys.
- **Integrations** — signature-verified, idempotent webhook handling, with a fixed
  two-plan Stripe subscription as the bundled worked example.
- **Configurable billing, when the task needs it** — `references/subscriptions-and-tagging.md`
  describes a data-driven architecture for admin-managed subscription levels, arbitrary
  billing durations (including lifetime and custom), first-class user tags, and plan
  entitlements kept separate from authorisation; `references/invoicing.md` extends it with
  server-generated, numbered, immutable invoice and credit-note PDFs. Neither is wired into
  the bundled template's example app — they are architecture to build to when a request
  asks for configurability the fixed example does not provide.
- **Platform operations the bundled template doesn't ship** — `references/email.md`,
  `references/background-jobs.md`, `references/rate-limiting.md` and
  `references/audit-logging.md` cover transactional email, scheduled sweeps/async work,
  rate limiting beyond Better Auth's own endpoints, and privileged-action audit logging —
  four concrete, confirmed gaps between "the demo runs" and "this is production-ready,"
  with a worked implementation shape for each.
- **Quality** — Vitest unit and integration tests, Playwright journeys, coverage
  thresholds, ESLint with zero-warning policy, Prettier, knip, commitlint and Husky.
- **Delivery** — Docker Compose for local data, GitHub Actions for CI, deployment and
  dependency review.

## 7. Configuration

- **Environment variables** live in `template/.env.example` and are validated in
  `template/src/lib/env.ts`. Adding one variable means editing both files plus the
  `runtimeEnv` map; the README of the generated project records the same rule.
- **OAuth providers** are enabled per provider in
  `template/src/server/auth/providers.ts`; the credentials block in `.env.example`
  (`GOOGLE_*` through `ATLASSIAN_*`) is the checklist of what each one needs.
- **Local database** — `docker compose up -d db` starts PostgreSQL on port 5432 with the
  credentials baked into `DATABASE_URL`, and a second `webapp_test` database (see
  `template/docker/init-test-db.sql`) for the integration suite's `TEST_DATABASE_URL`.
- **Agent behaviour** — `SKILL.md` holds the operating rules (pnpm only, no invented
  scripts or variables, migrations before manual SQL, data over enums for subscriptions).
  Edit that file if your team wants different gates; everything else in the skill is
  template content.

## 8. Limitations

- The template targets Next.js 15 with the App Router. Pages Router and other frameworks
  are out of scope.
- The bundled examples assume a single PostgreSQL database. Multi-region, sharded or
  serverless-per-tenant database designs need work that this skill does not describe.
- OAuth credentials, hosting accounts, domain names and payment-provider accounts cannot
  be provisioned by the agent; it wires configuration and tells you which values to supply.
- The template establishes structure and guardrails, not product features: dashboards,
  billing plans and email templates are examples to extend, not finished surfaces.
- `references/subscriptions-and-tagging.md`, `references/invoicing.md`, `references/email.md`,
  `references/background-jobs.md`, `references/rate-limiting.md` and
  `references/audit-logging.md` are architecture guidance, not bundled code — applying
  them means writing new schema, services and screens in the generated project, following
  the patterns described.
- Automated accessibility, load and penetration testing are not part of the gates.
- The migration baseline (`0000_init.sql` plus `0001_invitations_and_auth_columns.sql`) is
  an example schema. Changing it before a production release is normal; changing it after
  one requires a new migration.

## 9. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `Invalid environment variables` at boot | `src/lib/env.ts` rejected a value: a missing required variable or a malformed URL. Compare `.env.local` with `.env.example`. |
| `ECONNREFUSED 127.0.0.1:5432` | The database container is not running: `docker compose up -d db`, then `pnpm db:migrate`. |
| `role "postgres" is not permitted to log in` or password auth fails against a long-running local container | The container's role state drifted from a previous, unrelated run against the same volume. `docker compose down -v && docker compose up -d db`, then re-run migrations — the volume is disposable local data, not a backup. |
| `relation "users" does not exist` | The baseline migration was never applied in this database: `pnpm db:migrate`. |
| `drizzle-kit: command not found` | Dependencies were installed with npm or yarn: remove `node_modules`, `pnpm install`. |
| Hooks do not run | Husky was not installed (`pnpm prepare`) or the repository was cloned without `.git`. |
| `pnpm test:e2e` cannot reach the app | Playwright starts the app through `webServer`; a busy port or a failing build leaves it unreachable. Run `pnpm build` first and read the Playwright report. |
| Coverage gate fails on unrelated files | The thresholds are global. Add tests for the changed area rather than lowering thresholds further in `vitest.config.ts` — see the comment beside them for why the current floor is already set at the measured baseline, not at an aspirational number. |
| OAuth callback error / `redirect_uri_mismatch` | The provider console must list exactly `${NEXT_PUBLIC_APP_URL}/api/auth/callback/<provider>`. |
| A subscription level rename changed historical invoices or tags | The stable id and the display name were conflated. See `references/subscriptions-and-tagging.md`'s data model: `id`/`key` is the foreign key, `name` is cosmetic. |

## 10. Development and validation

The skill is entirely static content: Markdown documentation, configuration files and the
template project. There is no runtime code, so it works offline and needs no build step.

This revision was validated by actually running the gates, not only by reading the code:

- `pnpm format:check`, `pnpm lint` (zero warnings) and `pnpm typecheck` pass.
- `pnpm test` and `pnpm test:coverage` pass against a real, freshly migrated PostgreSQL
  database (`docker compose up -d db`, then `pnpm db:migrate` against
  `TEST_DATABASE_URL`) — unit and integration suites both green, coverage at or above the
  thresholds in `vitest.config.ts`.
- `pnpm build` succeeds.
- `pnpm knip` passes.
- Structural checks for the skill's own file inventory, documentation cross-references,
  script contract, environment-variable coverage, workflow security and server/client
  boundary live in `tests/test_skill_assets.py` and pass.

What was **not** executed: `pnpm test:e2e` (Playwright needs installed browsers and a
running build, neither provisioned in the authoring environment), and the six documents
`subscriptions-and-tagging.md`, `invoicing.md`, `email.md`, `background-jobs.md`,
`rate-limiting.md` and `audit-logging.md` describe an architecture to build, not code in
`template/` — there is nothing runnable to validate there beyond the documents' internal
consistency with the rest of the skill.

Run the structural tests yourself with:

```bash
python3 -m unittest discover -s tests -v
```
