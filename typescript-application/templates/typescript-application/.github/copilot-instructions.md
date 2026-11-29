# Copilot instructions

The authoritative instructions for this repository are in [`AGENTS.md`](../AGENTS.md) at the
repository root. Follow them. In short:

- Package manager is pnpm; install with `pnpm install --frozen-lockfile`.
- Before proposing a change as finished, it must pass `pnpm format:check`, `pnpm lint`,
  `pnpm typecheck`, `pnpm test:coverage` and `pnpm build`.
- TypeScript is strict: no `any`, no non-null assertions in `src/`, validate every
  external input with Zod, and keep business rules free of Fastify, Drizzle and pino
  imports.
- Use `request.log` or an injected `Logger`, never `console`. Throw `AppError` subclasses
  for expected failures.
- Follow the `src/modules/projects/` structure for new features and add unit and
  integration tests for success and failure paths.
