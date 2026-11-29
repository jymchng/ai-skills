# Contributing

Thanks for taking the time to contribute. This document describes how we work in this repository:
the setup, the conventions the hooks and CI enforce, and what a reviewer expects to see in a pull
request. It is intentionally specific — the rules exist so review conversations can be about the
design rather than about formatting.

By participating you agree to follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Contents

- [Setting up](#setting-up)
- [The change workflow](#the-change-workflow)
- [Commit messages](#commit-messages)
- [Branch naming](#branch-naming)
- [Pull requests](#pull-requests)
- [Definition of done](#definition-of-done)
- [Code conventions](#code-conventions)
- [Testing expectations](#testing-expectations)
- [Database changes](#database-changes)
- [Environment variables](#environment-variables)
- [Dependencies and GitHub Actions](#dependencies-and-github-actions)
- [UI and accessibility](#ui-and-accessibility)
- [Documentation](#documentation)
- [Releases](#releases)
- [Reporting bugs and security issues](#reporting-bugs-and-security-issues)

## Setting up

Prerequisites: Node.js 22.12 or newer, pnpm 11, Docker (for PostgreSQL 16).

```bash
corepack enable          # provides the exact pnpm version from package.json
pnpm install             # also installs the husky hooks via `prepare`
cp .env.example .env     # then fill in the required values (see README)
docker compose up -d     # PostgreSQL 16 with `webapp` and `webapp_test`
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Verify the setup before you start changing code:

```bash
pnpm check     # format, lint, types, unit tests with coverage
```

If `pnpm check` is green on a clean checkout, any later failure is yours and not the environment's —
which is exactly the property worth having.

### Editor setup

- Install the ESLint, Prettier and Tailwind CSS IntelliSense extensions for your editor.
- Turn on format-on-save with Prettier, using the repository configuration.
- TypeScript must use the workspace version so editor diagnostics match `pnpm typecheck`.

### Local hooks

| Hook         | Command                       | Why                                                                        |
| ------------ | ----------------------------- | -------------------------------------------------------------------------- |
| `pre-commit` | `pnpm exec lint-staged`       | ESLint `--fix` and Prettier on staged files, sub-second on a normal change |
| `commit-msg` | `commitlint`                  | Rejects a malformed subject before the commit object exists                |
| `pre-push`   | `pnpm typecheck && pnpm test` | Catches type errors and broken tests before they reach CI                  |

Hooks are fast by design. If one blocks you on something that is slow rather than wrong, that is a
bug in the hook — open an issue. `--no-verify` exists, but a bypassed hook protects nothing, and CI
will run the same checks anyway.

## The change workflow

1. **Open or find an issue.** Describe the problem before the patch. A pull request with no issue is
   fine for typos and one-line fixes; anything larger needs a line of context.
2. **Branch from `main`**, named as described in [Branch naming](#branch-naming).
3. **Write the test first** when you are fixing a bug. A failing test that reproduces the report is
   the most useful line in the pull request.
4. **Keep the change reviewable.** Separate refactors from behaviour changes; a reviewer cannot
   verify both at once.
5. **Run the full gate locally**: `pnpm check`, plus `pnpm build` if you touched routing,
   configuration or a dependency, plus `pnpm test:e2e` if you touched a user journey.
6. **Open the pull request** using the template, link the issue, and describe what you verified.
7. **Address review comments** with new commits. We squash on merge, so history cleanliness is not a
   reason to force-push — a reviewable comment thread is worth more.
8. **Merge** once the required checks pass and a reviewer approves. Merging is the author's job.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/) are enforced by `commitlint` in the
`commit-msg` hook and interpreted by tooling:

```
<type>(<scope>): <subject>

<body>

<footer>
```

| Type       | Use for                                             |
| ---------- | --------------------------------------------------- |
| `feat`     | A user-visible capability                           |
| `fix`      | A user-visible defect                               |
| `perf`     | A change made for speed or memory                   |
| `refactor` | Behaviour-preserving restructuring                  |
| `test`     | Tests only                                          |
| `docs`     | Documentation only                                  |
| `build`    | Build system, bundler, dependency wiring            |
| `ci`       | Workflows and pipeline configuration                |
| `chore`    | Tooling, formatting, anything without a better type |

Rules that reviewers hold you to:

- Subject in the imperative mood, lower case, no trailing period, at most 72 characters:
  `fix: scope project queries by tenant id`.
- Scope is the area, not the file: `feat(billing): add enterprise plan upgrade`. Dependabot uses
  `chore(deps)` and `ci(deps)` — matching those keeps the changelog grouping clean.
- The body explains **why**, and what the alternatives were. The diff already explains what changed.
- Reference issues in the footer: `Closes #123`.
- Breaking changes use `!` after the type/scope and a `BREAKING CHANGE:` footer describing the
  migration.

## Branch naming

```
feat/<short-slug>      fix/<short-slug>      chore/<short-slug>
docs/<short-slug>      refactor/<short-slug> test/<short-slug>
```

Branches are short-lived. If a branch is older than a week, rebase it on `main` and re-run
`pnpm check` before asking for review — stale branches are the main source of "passes locally" CI
failures.

## Pull requests

A good pull request is reviewable in one sitting.

- **One logical change.** If the description needs the word "also", it is probably two pull requests.
- **Small.** Target under ~400 changed lines, excluding lockfiles, generated `components/ui` files and
  snapshots. Larger changes need a design note in the description.
- **Described.** What problem, what approach, what you rejected, how you verified it. Screenshots or a
  short recording for anything visual.
- **Linked.** Reference the issue (`Closes #123`).
- **Green.** All required checks pass: `quality`, `unit`, `build`, `e2e`, and `Review dependency
changes`.
- **Focused.** No drive-by reformatting. Prettier and ESLint keep the format consistent; a diff full
  of whitespace hides the real change.

Reviewers aim to respond within one working day. Approval means "I would ship this"; if you are
unsure about a detail, say so in the comment rather than approving silently.

## Definition of done

A change is done when all of these are true:

- [ ] Behaviour is covered by a test at the right level (unit, integration or end-to-end).
- [ ] `pnpm check` passes locally; coverage did not go down.
- [ ] New environment variables are added to `.env.example` **and** `src/lib/env.ts`.
- [ ] Schema changes ship with a generated migration and, where useful, a seed update.
- [ ] User-facing strings and UI meet the accessibility rules below.
- [ ] `README.md` or another document is updated if behaviour, configuration or commands changed.
- [ ] Queries touching tenant-owned data are scoped by tenant id.
- [ ] No new `any`, no `@ts-expect-error` without a comment explaining why, no commented-out code.
- [ ] Commit subjects follow Conventional Commits.

## Code conventions

**TypeScript.** `strict` is on and the template treats `any` as a defect. Prefer `unknown` plus a Zod
parse at the boundary (a route handler, a webhook, a form) so invalid data cannot travel inward.
Export types with `export type`, and import types with `import type`.

**Structure.**

| What                     | Where                                                     |
| ------------------------ | --------------------------------------------------------- |
| Pages, layouts, handlers | `src/app` — thin: parse, authorise, call, render          |
| Components               | `src/components` — props in, markup out, no data fetching |
| shadcn/ui primitives     | `src/components/ui` — generated, avoid hand-editing       |
| Database access          | `src/db` — schema, client, queries, migrations, seed      |
| Configuration            | `src/lib/env.ts` — the only reader of `process.env`       |
| Shared helpers           | `src/lib` — pure, testable functions                      |

**Rules of thumb.**

- Server Components by default; add `"use client"` at the smallest leaf that needs it.
- Import through the `@/` alias, never through long relative chains.
- Validate every external input — form data, search params, webhook bodies, third-party responses.
- Never read `process.env` outside `src/lib/env.ts`; a reviewer will ask you to move it.
- Tenants: `[orgSlug]` is resolved to an organisation the user belongs to, on the server, before any
  query runs. Scope by `organisationId` in the data layer and never accept an organisation id from a
  request body or a query string.
- Errors: throw for programmer errors, return typed results for expected failures. User-facing
  messages must not leak internals; logs may.
- No secrets, tokens or personal data in `console.log`.

**Formatting** is not a discussion: `pnpm format` decides. `prettier-plugin-tailwindcss` also sorts
class names inside `cn()`, `cva()`, `clsx()` and `twMerge()`.

## Testing expectations

| Layer       | Tool         | Use it for                                                           |
| ----------- | ------------ | -------------------------------------------------------------------- |
| Unit        | Vitest       | Pure functions, validation schemas, query-key helpers, reducers      |
| Integration | Vitest + MSW | Route handlers, data-access functions, form flows with mocked HTTP   |
| End-to-end  | Playwright   | Sign-in, tenant switching, billing, anything money or access touches |

How we work:

- **Test the behaviour, not the implementation.** A test that breaks when you rename a private
  function is a liability.
- **One assertion story per test.** Name tests after the expected behaviour:
  `it("rejects a project belonging to another tenant")`.
- **Mock at the boundary.** MSW intercepts HTTP, not your modules; do not mock `fetch` by hand or
  stub a data-access function that has a test of its own.
- **Deterministic data.** Derive fixtures from factories, never from a shared mutable object.
  `tests/setup.ts` clears mocks between tests.
- **The 81 % floor is in `vitest.config.ts`.** Raise it as coverage improves; never lower it to land a
  change. If a change drops coverage, add the missing test rather than an ignore comment.
- **End-to-end specs are the tenant-isolation guard.** A failure in
  `e2e/tenant-isolation.spec.ts` is a security regression: stop and fix it, do not retry it.
- Playwright runs `pnpm dev` locally and `pnpm start` in CI. Reproduce a CI failure with
  `pnpm build && CI=1 pnpm test:e2e` before pushing a "fix".

## Database changes

1. Edit the schema in `src/db`.
2. `pnpm db:generate` to create a migration — and **read the generated SQL**. Drizzle infers
   renames and drops conservatively; a wrong inference on a populated table is a data-loss incident.
3. `pnpm db:migrate` locally, then update `src/db/seed.ts` if the demo data needs the new shape.
4. Commit the schema, the migration and the seed together. A schema change without its migration
   breaks the deploy job, which runs migrations before code.

Hard rules:

- **Never edit an applied migration.** It has already run in production; add a new one.
- **Migrations are forward-only.** There is no down path in the pipeline. To reverse a change, ship a
  new migration.
- **Expand, then contract.** Add the column, backfill, deploy code that reads both shapes, and only
  then remove the old one. One deploy must never break the previous release's code.
- **Money and access control deserve an index and a test** — usually an end-to-end one.
- `pnpm db:push` is for throwaway prototyping against a local database. Anything that reaches a
  shared environment goes through a migration.

## Environment variables

Adding configuration is a three-file change:

1. Add the variable to `.env.example`, next to its related variables, with a safe placeholder and a
   one-line description. No real values, ever.
2. Declare it in `src/lib/env.ts` in the correct block — `server`, `client` (`NEXT_PUBLIC_*` only) or
   the optional section — with a Zod schema that states the type and constraints.
3. Document it in the README table if it is not self-evident.

Rules:

- `NEXT_PUBLIC_*` is embedded in the browser bundle. Never put a secret behind that prefix.
- Optional integrations must degrade gracefully: if the Stripe or Sentry variables are absent, the
  application must still boot and serve traffic.
- Never commit `.env`. If you suspect a secret leaked, rotate it first and tell the maintainers — the
  git history is the least of the problem.
- `SKIP_ENV_VALIDATION` is for container builds and CI only. Never set it in a deployed environment.

## Dependencies and GitHub Actions

Every dependency is a long-term liability, so a new one needs a reason in the pull request
description: what it does, why the platform or an existing package cannot do it, its licence, and its
approximate bundle cost (`pnpm analyze`). Prefer a small, maintained package over a framework.

- Production dependencies should be pinned within a minor range and reviewed for licence
  compatibility. `AGPL-3.0` and `SSPL-1.0` are rejected by the dependency-review workflow.
- Run `pnpm knip` after removing code or a dependency; it is the cheapest way to notice an orphan.
- Dependabot opens grouped PRs weekly: `chore(deps)` for runtime, `chore(deps-dev)` for tooling,
  `ci(deps)` for actions. Patch and minor groups merge quickly once CI is green. Majors
  (`next`, `react`, `typescript`, `eslint`, `vitest`) are ignored on purpose — raise them in a
  dedicated branch with the configuration open.
- **GitHub Actions must be pinned to a full commit SHA** with the release tag in a trailing comment:

  ```yaml
  uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2
  ```

  A tag is mutable; a SHA is not. Dependabot updates the SHA and the comment together, so keep the
  format or it will stop tracking.

- Workflow changes need `actionlint`-clean YAML and a `permissions:` block that grants the minimum
  needed — no workflow gets `write-all`.

## UI and accessibility

- shadcn/ui components are generated, not written: `pnpm dlx shadcn@latest add <component>`. Customise
  through props and Tailwind classes; hand-editing `src/components/ui` makes the next regeneration a
  merge conflict.
- Any component with behaviour beyond rendering gets a story in `.storybook` and, if it is
  interactive, a test.
- Accessibility is part of the definition of done, not a follow-up: keyboard reachable, visible focus,
  a label for every input, `alt` text for meaningful images, and colour contrast checked for both
  themes. The Storybook `a11y` addon reports violations while you build.
- User-facing copy is written in sentence case and is translatable: no string concatenation.

## Documentation

Documentation is part of the change, not a follow-up:

- New command, script or workflow → `.env.example`, `README.md`.
- New or changed environment variable → `.env.example`, `src/lib/env.ts`, README table.
- Architecture-level decision → a short note in the pull request, and a paragraph in the README when
  it changes how the next person should think about the code.
- Developer-facing rules → this file.
- A changed default or a rejected alternative → the matching document under `references/`
  (`architecture.md`, `tooling.md`, `database.md`, `testing.md`, `security.md`, `deployment.md`,
  `monorepo.md`, `auth.md`, `state-management.md`, `billing.md`, `observability.md`). Each one
  carries the decision and its cost, so an update there is what stops the next person
  re-litigating it.

Write for the reader who arrives in six months with no context. Prefer one accurate sentence to a
paragraph of aspiration.

## Releases

1. `main` is always releasable; the CI gate is what makes that true.
2. Tag an annotated release from a green `main`: `git tag -a v1.4.0 -m "v1.4.0" && git push origin v1.4.0`.
3. The tag triggers `.github/workflows/deploy.yml`: `preflight` → `migrate` → `deploy`, with the
   protected `production` environment approving the release.
4. Watch the run. The `deploy` job smoke-tests the deployed URL; a failure there means the release did
   not happen, even if the upload succeeded.
5. Roll back code by redeploying the previous tag. Roll back a schema change with a new forward
   migration — never by editing history.

Manual releases use `workflow_dispatch` with the `confirm` input set to `deploy`.

## Reporting bugs and security issues

- **Bugs and feature requests:** open an issue with reproduction steps, expected and actual behaviour,
  and the commit or version you tested. A failing test is the ideal attachment.
- **Security vulnerabilities:** do not open a public issue. Report privately to the maintainers with
  reproduction steps and impact; we aim to acknowledge within two working days and to agree a
  disclosure timeline with you.
- **Flaky tests:** treat them as bugs. Add the failing seed or trace from the Playwright report, and
  fix the synchronisation rather than increasing the timeout.
