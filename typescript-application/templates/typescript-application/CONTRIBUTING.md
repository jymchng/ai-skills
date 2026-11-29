# Contributing

## Set up

```bash
pnpm install --frozen-lockfile
cp .env.example .env
docker compose up -d db
pnpm db:migrate
```

See [`docs/development.md`](docs/development.md) for the daily workflow.

## Before you open a pull request

All of these must pass; CI runs the same commands.

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:coverage     # unit + integration; needs the database from `docker compose up -d db`
pnpm build
```

or `pnpm check` for the lot.

## Standards

- **TypeScript:** strict mode stays on. No `any`, no unexplained `@ts-ignore`, no non-null
  assertions in `src/`. Validate anything that crosses a boundary with Zod.
- **Structure:** follow `src/modules/projects/`. Business rules do not import Fastify,
  Drizzle or pino; `tests/unit/architecture.test.ts` enforces it.
- **Tests:** every change ships with tests for the success and the failure path. Coverage
  stays at or above 81% on every metric; do not add logic to the exclusions to reach it.
- **Migrations:** generated with `pnpm db:generate`, reviewed, committed with the schema
  change, never edited after they have been applied anywhere.
- **Dependencies:** add one only when the platform or an existing dependency cannot do the
  job. State what it replaces or adds in the pull request, and check its maintenance and
  licence. Commit `pnpm-lock.yaml` changes with the `package.json` change.
- **Secrets:** never commit `.env`, tokens or production data. CI scans for verified
  secrets.
- **Docs:** update `README.md`, `docs/` and `AGENTS.md` when behaviour, commands or
  configuration change. Document only commands that exist in `package.json`.

## Commits and pull requests

- Imperative, specific subject lines ("Reject blank project names"), one logical change per
  commit; the body explains why when it is not obvious.
- Keep pull requests small enough to review. Describe the change, how you tested it, and
  anything deployment-relevant (migrations, new variables).
- A pull request that changes the database schema must say whether the previous release
  can run against the new schema.

## Reporting security problems

Do not open a public issue for a vulnerability. Use GitHub's private vulnerability
reporting (the "Report a vulnerability" button on the repository's Security tab; enable it
under Settings, Code security if it is off).
