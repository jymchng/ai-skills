# Architecture

How to classify the application, pick the smallest framework that fits, and draw module boundaries an agent can navigate without rediscovering them.

Select architecture from the actual requirements, not from the canonical stack in `SKILL.md`. A three-route webhook receiver and a multi-tenant SaaS API share a language, not a structure. Everything below is a default to deviate from deliberately, in writing.

## Principles that decide design questions

| Principle | Rule | Why | How you notice a breach |
| --- | --- | --- | --- |
| Types are contracts, data is untrusted | Every external value is parsed at the boundary into a typed value. See `typescript-standards.md`. | A TypeScript type is erased at runtime; it never validated anything. | `as SomeType` on a `JSON.parse`, `req.body` or `process.env` value. |
| Smallest architecture that works | Add a layer, a package or a framework only when a present requirement needs it. | Every layer is code a reader must hold in their head. | A `services/` folder whose files each forward one call to a `repository`. |
| Failure is part of the design | Every I/O call has a timeout, an error path and a test of that path. | Production is mostly the unhappy path. | A `try/catch` that logs and continues; a fetch with no `signal`. |
| Explicit over implicit | Dependencies are passed in; configuration is read once; no hidden global state. | Tests and agents can see what a function needs from its signature. | `import { db } from "../db"` inside business logic. |
| Boundaries are enforced, not hoped for | Module public APIs and import direction are checked by a tool in CI. | Convention erodes within weeks. | `import ... from "../users/internal/queries"` from another module. |
| Decisions leave a record | A major dependency or structural choice gets a short ADR. | The next maintainer should not have to reverse-engineer intent. | A framework swap with no document explaining the trigger. |

## Classify before you build

| Category | Default shape | Template in this skill |
| --- | --- | --- |
| HTTP API / backend service | Fastify or Hono, Zod, PostgreSQL, one process | `templates/typescript-application/` (Fastify, Zod, Drizzle, pino) |
| MCP server | Official SDK, stdio and/or Streamable HTTP | `templates/typescript-mcp-server/`; see `mcp-servers.md` |
| Edge / serverless HTTP | Hono, `fetch`-style handlers, platform bindings | `templates/typescript-worker/`; see `deploy-cloudflare-workers.md`, `deploy-wasmer.md` |
| Full-stack web app | A meta-framework (see below) | Guidance only here; a separate `webapp-project` skill in this repository ships a Next.js template |
| Browser SPA | React, Vue, Svelte or Solid plus a typed API client | Guidance only: `frontend.md` |
| CLI | Commander or Yargs; Clack or Ink for interactive UIs | Guidance only |
| Background worker / scheduled job | Queue consumer or cron entry point sharing the backend's modules | Guidance only: `async-concurrency.md` |
| Event-driven, WebSocket, streaming | Backend plus a broker or a stateful edge primitive | Guidance only |
| Desktop (Electron, Tauri) | Hardened main process, typed IPC, no unrestricted OS access from UI code | Guidance only |
| Monorepo of several of the above | pnpm workspaces | `monorepo.md` |

This skill ships three templates. It does **not** ship frontend, CLI or desktop templates; for those it gives rules and decision criteria, and you generate the project with the framework's own scaffolder, then apply this skill's standards.

CLI requirements that are easy to forget: predictable exit codes (0 success, non-zero failure, distinct code for usage errors), `--help` generated from the same definitions that parse arguments, errors on stderr and data on stdout, and command handlers written as plain functions so tests call them without spawning a process.

Desktop requirements: treat the renderer as untrusted web content. Expose a narrow, typed, allowlisted command surface across the IPC boundary; validate every IPC payload as you would an HTTP body.

## Framework selection (Node and edge HTTP)

Versions below were checked against the npm registry on 2026-11-29.

| Framework | Version seen | Choose it when | Avoid it when |
| --- | --- | --- | --- |
| Fastify | 5.12.x | Node-only service; you want schema-first routes, a plugin lifecycle (encapsulation, hooks) and strong performance without a DI framework | The code must run unchanged on Workers, Deno or Bun |
| Hono | 4.13.x | Runtime portability (Workers, Wasmer/WinterJS, Bun, Deno, Node) or a small service; Web-standard `Request`/`Response` | You depend on Node-specific plugin ecosystems (e.g. Fastify plugins) |
| NestJS | 12.6.x | A large team that benefits from enforced module and DI conventions, decorators, and a standard structure; or an existing Nest codebase | You want DI only: manual composition (below) costs less than a framework |
| Express | 5.3.x | An existing Express codebase or a dependency that is Express middleware | Greenfield: you give up built-in schema validation and typed routes |
| Koa | 3.3.x | An existing Koa codebase | Greenfield |
| Native `node:http` | n/a | A health-check sidecar or a handful of routes where a framework is more code than the problem | Anything with auth, validation and more than a few routes |

Decision rule, in order: (1) must it run off Node? Hono. (2) Is there an existing framework? Keep it. (3) Is the team large enough that enforced structure beats flexibility? NestJS. (4) Otherwise Fastify. Do not add NestJS merely to obtain dependency injection.

Full-stack frameworks (Next.js, React Router framework mode, TanStack Start, SvelteKit, Nuxt, Astro): choose on rendering model (static, SSR, streaming), where server code runs, data-loading model, and deploy target. In a project that already uses one, follow its established router (App Router vs Pages Router) and do not mix patterns. Check a framework's maturity and your deploy target's support before committing; both change faster than this document.

## Layers and import direction

Layers exist to keep business rules independent of I/O. They are a tool for non-trivial domains, not a requirement.

| Layer | Contains | May import | Must not import |
| --- | --- | --- | --- |
| Presentation | Routes, handlers, CLI commands, UI components | Application | Infrastructure internals |
| Application | Use cases, orchestration, transaction boundaries | Domain, interfaces for infrastructure | A framework's request/response types |
| Domain | Entities, value objects, business rules, domain errors | Nothing outside itself | Database, HTTP, SDKs, `process.env` |
| Infrastructure | Database, cache, queues, external APIs, filesystem | Domain types (to implement interfaces) | Presentation |

Collapse layers when they add nothing. A CRUD module with no business rules is `routes -> service -> repository` at most; a utility service is one file. The rule is the import direction, not the folder count.

## Module boundaries

Organise by business capability (`users`, `projects`, `billing`), not by technical kind (`controllers/`, `models/`).

| Rule | Detail |
| --- | --- |
| One public entry point | A module's `index.ts` re-exports its public surface. Nothing outside the module imports its other files. |
| Explicit dependencies | A module declares what it needs as constructor or factory arguments. No reaching into another module's repository. |
| No cycles | `users -> projects -> users` means two modules are really one, or a third module owns the shared concept. |
| Shared code is earned | `shared/` holds genuinely cross-cutting, domain-free helpers (result type, id helpers). Business code in `shared/` is a module that has not been named. |
| Enforce in CI | Use a boundary or cycle checker (for example `dependency-cruiser`, `madge` or `eslint-plugin-boundaries`; all three existed on npm when checked) and fail the build on violations. |

Documented layout of the backend template (see its `docs/architecture.md` for the authoritative version): `src/config` (typed environment), `src/modules/<capability>` (routes, handlers, service, repository, schemas, errors), `src/infrastructure` (database, external services), `src/errors`, `src/observability`, `src/shared`, with `tests/unit` and `tests/integration` mirroring it. Read `src/modules/` in that template for a worked example before inventing a structure.

## Explicit dependency composition

Pass dependencies in; build the object graph once, at the edge of the process (the composition root). This type-checks under the strict flags in `typescript-standards.md`:

```ts
export interface Logger {
  info(fields: Record<string, unknown>, message: string): void;
}

export interface User {
  readonly id: string;
  readonly email: string;
}

export interface UserRepository {
  findById(id: string): Promise<User | null>;
}

export class NotFoundError extends Error {
  constructor(
    readonly resource: string,
    readonly id: string,
  ) {
    super(`${resource} ${id} not found`);
  }
}

export interface UserService {
  getUser(id: string): Promise<User>;
}

export function createUserService(deps: {
  readonly repository: UserRepository;
  readonly logger: Logger;
}): UserService {
  return {
    async getUser(id) {
      deps.logger.info({ userId: id }, "fetching user");
      const user = await deps.repository.findById(id);
      if (user === null) throw new NotFoundError("user", id);
      return user;
    },
  };
}

// Composition root: the only place that knows every concrete implementation.
export interface Infrastructure {
  readonly logger: Logger;
  readonly userRepository: UserRepository;
}

export function compose(infra: Infrastructure) {
  const users = createUserService({
    repository: infra.userRepository,
    logger: infra.logger,
  });
  return { users } as const;
}
```

Tests build the same graph with an in-memory repository; nothing needs a container or a mocking framework to substitute a dependency.

## Alternatives and trade-offs

| Approach | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| Manual composition (above) | Zero dependencies; the graph is readable code; type errors show a missing dependency | Wiring grows linearly with module count | Default for services up to a few dozen providers |
| NestJS modules + decorators | Enforced structure, lifecycle hooks, ecosystem | Decorator metadata, framework coupling, slower onboarding for non-Nest engineers | Large team, existing Nest code |
| DI container library (e.g. Awilix, tsyringe) | Auto-wiring, scoped lifetimes | Hidden graph, runtime failures instead of type errors, a service-locator temptation | Many request-scoped dependencies where manual wiring is genuinely noisy |
| Full domain-driven layout | Business rules isolated and testable | Boilerplate that a CRUD app never repays | A domain with real invariants and several consumers |
| Single-file / flat `src/` | Nothing to navigate | Does not scale past a few hundred lines per file | CLIs, one-purpose workers, prototypes |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Tests need a running database to test a business rule | The rule imports infrastructure directly | Move the rule behind an interface; inject the repository |
| Circular import at startup (`undefined` at module load) | Two modules import each other's internals | Introduce a third module for the shared concept or invert one dependency through an interface |
| Every change touches five folders | Organised by technical kind, not capability | Regroup by capability; keep one module's files together |
| A global `container.get(...)` appears in business code | A service locator replaced explicit dependencies | Pass the dependency as an argument; keep the container (if any) in the composition root |
| Framework types leak into the domain (`FastifyRequest` in a service) | Handler logic was pushed down instead of parsed at the edge | Handlers parse and validate, then call services with plain typed values |
| An abstraction has exactly one implementation and no test double | Premature layering | Delete the interface until a second implementation or a test needs it |

## Related references

- `typescript-standards.md` — the compiler flags, type design and boundary validation these rules assume.
- `backend-api.md`, `persistence.md` — what the presentation and infrastructure layers contain in an HTTP service.
- `security.md` — authorization belongs next to the protected operation, inside this structure.
- `async-concurrency.md` — workers and queue consumers as additional entry points.
- `monorepo.md` — drawing the same boundaries across packages.
- `documentation-ai.md` — recording the structure so agents do not rediscover it.
