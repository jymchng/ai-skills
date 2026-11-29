# Testing

Vitest for everything that runs in a process, Playwright for journeys that need a real browser, and a coverage gate of **81% on lines, functions, branches and statements** that is earned by testing behaviour, never by excluding code.

Coverage is an indicator. A suite that reaches 81% with assertion-free tests is worse than one at 70% that fails when the code breaks, because it tells the next person the code is protected.

## Tooling

Versions verified against the npm registry on 2026-11-29.

| Tool | Version | Role |
| --- | --- | --- |
| `vitest` | 5.1.2 | Unit and integration runner (Node `^22.12 \|\| ^24 \|\| >=26`). |
| `@vitest/coverage-v8` | 5.1.2 | Coverage provider. Its peer dependency is the exact Vitest version, so pin both to the same number. |
| `msw` | 3.0.8 | HTTP mocking at the network boundary (Node `>=22.12`). |
| `@playwright/test` | 1.65.1 | Browser end-to-end tests. Only when the project has a browser UI. |

Do not run two test runners. Keep Jest only when an existing project already depends on it.

## Which level tests what

| Level | Tests | Rule |
| --- | --- | --- |
| Unit | Business rules, validation schemas, state transitions, error mapping, authorisation decisions, pure transforms | No I/O, no clock, no network. Deterministic and fast. |
| Integration | HTTP routes through the real app factory, repositories against real PostgreSQL, migrations, queue consumers, adapters | Real infrastructure, disposable data. Drive Fastify through `app.inject()` and Hono through `app.request()`, not a bound port. |
| End-to-end | Critical user journeys, auth flows, forms, authorisation in the browser | Few, slow, realistic. Never the only coverage of a rule. |
| Contract | Your assumptions about an external API: request shape, response schema, error format | Validate recorded or mocked responses with the same Zod schema production parses with. |
| Security | See below | Written as tests, so they run on every change. |

Layout: `tests/unit/`, `tests/integration/`, `tests/fixtures/`, `tests/factories/`, and `e2e/` for Playwright. Name test data builders as factories so a test states only the fields it cares about.

## The 81% gate

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html", "json-summary"],
      reportOnFailure: true,
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/**/*.d.ts", "src/index.ts"],
      thresholds: { lines: 81, functions: 81, branches: 81, statements: 81 },
    },
  },
});
```

| Setting | Why |
| --- | --- |
| `include: ["src/**/*.ts"]` | In Vitest 5 the default is "files that were imported during the test run" (verified on vitest.dev, 2026-11-29). An untested module is then invisible and the percentage lies. Always set `include`. |
| `reportOnFailure: true` | Default is `false`; without it a red run prints no report, so you see what broke but not how coverage moved. |
| four thresholds at 81 | `branches` is the hard one: every `if`, `??`, `catch` and `switch` arm is a branch. Failure paths need tests too. |
| `reporter` includes `lcov` and `html` | CI uploads them; the terminal table is for humans. |

CI must run `pnpm test:coverage` and let its exit code decide. Never restate the number from memory: read it from `coverage/coverage-summary.json` or the terminal table of a run you executed.

### Reaching 81% honestly

1. **Keep wiring thin.** Put routes, plugins and dependency composition in a `createApp()` factory the tests import; leave the process entry (`src/index.ts`) at a few lines of signal handling. Then the untested part is small enough to exclude honestly.
2. **Test behaviour through the public seam.** `app.inject()` a request and assert status, body and database effect. One such test covers the route, schema, handler, service, repository and error mapper at once.
3. **Read the per-file table, not the total.** Find the largest uncovered blocks and ask what behaviour they implement; write the test for that behaviour.
4. **Table-drive failure paths.** One `it.each` over invalid inputs, unauthorised roles or upstream errors covers many branches and documents the contract.
5. **Never lower a threshold to land a change.** Raising it is welcome; lowering it is a decision recorded in the PR with the measured baseline.

### Exclusion discipline

| May exclude | Must not exclude |
| --- | --- |
| Test files, type declarations, generated code | Services, repositories, validation, error handling |
| The process entry file, if it is wiring only and a built-artefact smoke test starts it | Authorisation, tenant scoping, money or date arithmetic |
| Framework entry points the framework alone can execute (document each) | Anything excluded "because it is hard to test" |

A file added to `exclude` needs a comment saying why. If you are excluding to reach the number, move the logic out of the file instead.

A floor must be a measured baseline that can fail. Prove it once when setting up: delete a test, run `pnpm test:coverage`, confirm a non-zero exit.

## Integration tests fail loudly

A suite that skips itself when its database is missing reports green with zero assertions, and coverage quietly drops or, if nobody enforces it, nobody notices. Required tests must never skip.

```ts
// tests/integration/support/global-setup.ts
export function requireTestDatabaseUrl(): string {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is required. Start Postgres (docker compose up -d db) and export it. This suite never skips.",
    );
  }
  return url;
}
```

| Script | Runs | Needs DB |
| --- | --- | --- |
| `test:unit` | `tests/unit` | No |
| `test:integration` | `tests/integration` | Yes, throws without it |
| `test:coverage` | both, thresholds enforced | Yes |

State in `AGENTS.md` which of these `pnpm test` runs. In CI, provide PostgreSQL as a service container and run migrations before the suite. Never point integration tests at the development database: use a separate database name and refuse to run if it matches `DATABASE_URL`.

## Test quality

- Deterministic: inject the clock and ID generator; use fake timers; never `setTimeout` to wait for something. Poll with a bounded `vi.waitFor` when you must observe asynchrony.
- Independent: no execution-order dependence; each test creates its own data and cleans up (truncate or transaction rollback). Run integration files serially or give each its own schema.
- Assert outcomes, not implementation: status codes, bodies, persisted rows, emitted events. Over-mocking proves the mocks.
- Cover boundaries and failures: empty, max-length, duplicate, concurrent, expired, malformed.
- A test that asserts a known bug as "expected" is a smell. Fix the bug and assert the correct behaviour; if it cannot be fixed now, `it.fails` with an issue link is more honest than a green test enshrining the defect.
- Mock at boundaries you own (repository interface, HTTP client), not at library internals.

## Security tests

| Case | Assert |
| --- | --- |
| No credentials / invalid / expired token | 401, no data, generic message |
| Valid user, wrong role or scope | 403 |
| Another tenant's resource id | 404, never the row |
| Malformed, oversized, wrongly typed body | 400/413 with the standard error shape, no stack trace |
| SQL metacharacters, path traversal, SSRF URLs | Rejected or inert |
| Burst past the rate limit | 429 with `Retry-After` |

## Validation hygiene

- `cmd | tail` returns the exit code of `tail`. A failing build piped through it looks green. Use `set -o pipefail`, check `${PIPESTATUS[0]}`, or redirect to a file and test `$?`.
- Report a result only after observing exit 0 from the command you name. "Tests pass" without a run is a guess.
- Run the suite from a clean checkout with `pnpm install --frozen-lockfile` before claiming a template works; dirty working trees hide missing files.

## Alternatives and trade-offs

| Choice | Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- | --- |
| Runner | Vitest | ESM and TypeScript native, fast, one config with coverage | Tracks Vite majors | Default for new work. |
| | Jest | Huge ecosystem | ESM and TS need extra setup | An existing project already uses it. |
| | `node:test` | Zero dependencies | Fewer features, thinner coverage tooling | Tiny libraries. |
| Coverage | v8 | Fast, no instrumentation, Vitest default | Slightly different branch accounting than Istanbul | Default. |
| | Istanbul (`@vitest/coverage-istanbul`) | Instrumented, stable numbers across runtimes | Slower | v8 gives unreliable results for your code shape. |
| Database | Real PostgreSQL (service container / compose) | Catches constraint, enum and index behaviour | Needs infrastructure | Anything that persists. |
| | Testcontainers | Per-run disposable DB without compose | Docker required in CI and locally | Many isolated suites. |
| | In-process emulator | No infrastructure | Diverges from real PostgreSQL | Unit-level repositories only, never as the sole persistence test. |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Coverage is high but a file is never imported | `include` not set; untested files are invisible | Set `coverage.include` to `src/**/*.ts`. |
| Run is red but no coverage report | `reportOnFailure` is `false` | Set it to `true`. |
| Integration suite is green in 200 ms | It skipped | Replace skip guards with a thrown error. |
| Passes locally, fails in CI | Shared database state or ordering | Isolate data per test; serialise integration files. |
| Coverage drops after a refactor | Logic moved into an excluded file | Move it back into `src/` and test it. |
| Flaky timing test | Real clock or sleep | Inject the clock; fake timers. |
| `vitest` and `@vitest/coverage-v8` version error | Versions differ | Pin both to the same exact version. |

## Related references

- `architecture.md` — the `createApp()` factory and dependency composition that make behaviour testable.
- `backend-api.md` — error format and status codes the tests assert.
- `persistence.md` — migrations and transaction behaviour under test.
- `security.md` — the controls the security table exercises.
- `build-release-ci.md` — the CI job that runs these gates with a PostgreSQL service.
- `tooling-dependencies.md` — runtime pinning and the other quality commands.
- `mcp-servers.md` — protocol and transport tests specific to MCP.
