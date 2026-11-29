@AGENTS.md

# CLAUDE.md

Everything project-specific is in `AGENTS.md` (imported above). This file adds only what
is particular to Claude Code.

- Start with `docs/architecture.md`, then read `src/modules/projects/` end to end before
  adding a module: it is the pattern to copy.
- Load files as you need them. `docs/` holds one topic per file; do not read all of it to
  change one route.
- Verification is `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:coverage`
  and `pnpm build`, each checked by its own exit code. Integration tests need PostgreSQL:
  `docker compose up -d db`, with `TEST_DATABASE_URL` from `.env.example`.
- Files not to modify casually: `migrations/` (generated, applied history), `pnpm-lock.yaml`
  (changed only through pnpm), `tsconfig.json` strictness flags, and the coverage
  thresholds in `vitest.config.ts`.
- Do not run deployment commands or anything that publishes images or packages from a
  session; CI does that on a tag.
