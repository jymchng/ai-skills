# TypeScript Standards

The compiler flags, type-design rules and runtime-validation boundary that make TypeScript a guarantee instead of an annotation layer.

A static type is erased at runtime. It proves that code is consistent with itself, not that the data entering the process matches. Every rule below follows from that: be strict inside, validate at the edge.

## Compiler baseline

Verified on 2026-11-29: `typescript@latest` on npm is **7.0.2** (the native-port line) and `typescript@6.0.3` is the last 6.x release. `typescript-eslint@8.74.0` declares the peer range `typescript >=4.8.4 <6.1.0`, so it does not accept 7.x. Decision rule:

| Situation | Pin |
| --- | --- |
| Project uses typescript-eslint (the default lint stack here) | `typescript` 6.0.x for the type-aware lint toolchain until its peer range admits 7 |
| Pure `tsc --noEmit` typecheck, no type-aware lint | 7.x is fine; re-check your editor, bundler and test-runner plugins first |
| Adopting 7.x anywhere | Fix the 6.0 deprecation errors first. Secondary sources (not the official release notes, which were not retrieved) report options removed in 7 as hard errors: `target: es5`, `moduleResolution: node10`/`classic`, `baseUrl`, `outFile`, the AMD/UMD/SystemJS module formats. Confirm against the 7.0 release notes before migrating |

Re-check `npm view typescript-eslint peerDependencies` before pinning; this row dates quickly. Also seen with TypeScript 6.0.3: when a config emits files, `rootDir` must be set explicitly (the compiler stops with TS5011 otherwise), so set it in `tsconfig.build.json`.

### The strict set

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true,
    "verbatimModuleSyntax": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "tests"]
}
```

| Flag | What it catches | Cost you accept |
| --- | --- | --- |
| `strict` | The umbrella: strict null checks, implicit `any`, `unknown` in `catch`, strict function types, `this` checks | None worth refusing |
| `noUncheckedIndexedAccess` | `items[0]` and `record[key]` are `T \| undefined`; stops "it's never empty" crashes | Explicit checks after indexing (use `.at()`, destructuring defaults, or a guard) |
| `exactOptionalPropertyTypes` | `{ timeout?: number }` rejects `timeout: undefined`; "absent" and "undefined" stay distinct | Pass-through of optional values needs a conditional spread or `\| undefined` in the type |
| `noImplicitOverride` | Silent breakage when a base method is renamed | `override` keyword on subclasses |
| `noFallthroughCasesInSwitch` | Accidental `switch` fall-through | An explicit `return`/`break` per case |
| `forceConsistentCasingInFileNames` | Imports that work on macOS and fail on Linux CI | None |
| `verbatimModuleSyntax` | Type-only imports must say `import type`; output matches source exactly | Write `import type` for types (lint can auto-fix) |
| `skipLibCheck` | Re-checking every dependency's `.d.ts` | You trust dependency types; your own code is still fully checked |

Add `noUnusedLocals` and `noUnusedParameters` when you want the compiler, not only ESLint, to flag dead code; note that exported symbols are never reported unused by the compiler, so a dead-export tool (such as knip) is a separate gate. Add `erasableSyntaxOnly` (TypeScript 5.8+) only when running `.ts` files directly through Node's type stripping, since it forbids enums, namespaces and parameter properties. `skipLibCheck` is the one flag in the set that relaxes checking; every other relaxation needs a written reason.

`module`/`moduleResolution`: `NodeNext` for Node ESM libraries and services (imports carry `.js` extensions); `Bundler` for code that a bundler or framework compiles. Do not mix per project.

### Config split

| File | Purpose | Includes |
| --- | --- | --- |
| `tsconfig.json` | Editor and `pnpm typecheck`; the strict set above | `src`, `tests`, config files that are TypeScript |
| `tsconfig.build.json` | Emits production output | extends the base, sets `noEmit: false`, `rootDir`, `outDir`; excludes tests, fixtures, stories |
| `tsconfig.test.json` (optional) | Adds test-runner globals or relaxes nothing | `tests` |

Production output must not contain test files or development-only code. Do not weaken a flag to make existing code compile; fix the code or record the exception beside the flag.

## Type design

| Rule | Why | Pattern |
| --- | --- | --- |
| No `any` | It switches off checking for everything it touches | Use `unknown`, then narrow. If a library forces `any`, confine it to one adapter file with a comment |
| Model state with discriminated unions | Impossible states become unrepresentable; the compiler checks exhaustiveness | A `status` literal discriminant plus an `assertNever` default |
| Derive types from schemas | One definition cannot drift from itself | `z.infer<typeof Schema>` |
| Brand identifiers selectively | Stops passing a `ProjectId` where a `UserId` is expected | `z.uuid().brand<"UserId">()`; brand only ids that cross many functions |
| Avoid assertions and `!` | An assertion is a promise the compiler cannot check | Narrow with a guard or parse; when an invariant is truly guaranteed, comment it |
| Prefer `readonly` and `as const` for stable contracts | Accidental mutation of shared data is a hard bug to find | `readonly` properties, `ReadonlyArray`, `satisfies` to check without widening |
| `null` vs `undefined` | Mixing them produces defensive code everywhere | `null` = a stored value is intentionally absent (DB); `undefined` = not provided. Pick once per project |
| Export deliberately | Everything exported is a contract someone depends on | Public surface through each module's `index.ts` |
| Generics where they remove duplication | Generic-heavy utility types are expensive to read | Introduce a type parameter when two call sites need it, not before |

This compiles under the strict set above (checked on 2026-11-29 with TypeScript 6.0.3, Zod 4.6.7):

```ts
import { z } from "zod";

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

export function assertNever(value: never): never {
  throw new Error(`Unhandled variant: ${JSON.stringify(value)}`);
}

export type SubscriptionState =
  | { readonly status: "trialing"; readonly trialEndsAt: Date }
  | { readonly status: "active"; readonly renewsAt: Date }
  | { readonly status: "cancelled"; readonly endedAt: Date };

export function describeState(state: SubscriptionState): string {
  switch (state.status) {
    case "trialing":
      return `trial ends ${state.trialEndsAt.toISOString()}`;
    case "active":
      return `renews ${state.renewsAt.toISOString()}`;
    case "cancelled":
      return `ended ${state.endedAt.toISOString()}`;
    default:
      return assertNever(state); // adding a status breaks the build here
  }
}

// Schema first: the type is derived, never hand-written twice.
export const UserIdSchema = z.uuid().brand<"UserId">();
export type UserId = z.infer<typeof UserIdSchema>;

export const CreateUserSchema = z.object({
  email: z.email(),
  displayName: z.string().trim().min(1).max(100),
});
export type CreateUserInput = z.infer<typeof CreateUserSchema>;

// Boundary parser: unknown in, Result out. No exception for expected bad input.
export function parseJson<T>(raw: string, schema: z.ZodType<T>): Result<T, string> {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return err("body is not valid JSON");
  }
  const parsed = schema.safeParse(data);
  return parsed.success ? ok(parsed.data) : err(z.prettifyError(parsed.error));
}

// noUncheckedIndexedAccess: element access is `T | undefined`, so check it.
export function firstOr<T>(items: readonly T[], fallback: T): T {
  const first = items[0];
  return first === undefined ? fallback : first;
}

// exactOptionalPropertyTypes: `undefined` must be allowed explicitly.
export interface RequestOptions {
  readonly timeoutMs?: number; // may be omitted, may NOT be set to undefined
  readonly signal?: AbortSignal | undefined; // may be omitted or undefined
}
// const bad: RequestOptions = { timeoutMs: undefined }; // error under the flag
```

Result values suit expected failures (validation, "not found"). Reserve thrown errors for conditions the caller cannot handle locally; throw `Error` subclasses with a stable `code`, never strings. In `catch`, the variable is `unknown` — narrow it before reading `.message`.

## Runtime validation

Everything that crosses a trust boundary is `unknown` until a schema says otherwise.

| Boundary | Parse with | Failure becomes |
| --- | --- | --- |
| HTTP body, query, params, headers | Route schema (see `backend-api.md`) | 422 with field errors |
| Environment variables | One `loadEnv()` at startup | Process refuses to boot |
| CLI arguments | The parser's schema, then a Zod pass for semantic rules | Usage error, exit code 2 |
| Webhook payloads | Verify signature on the raw body first, then schema | 400/401, nothing processed |
| External API responses | A response schema per call | An upstream-failure error; never trust a cast |
| Database JSON columns, queue messages, uploaded files | Schema at the read site | Dead-letter or error, not corrupted state |

Parse once at the boundary and pass typed values inward; do not scatter re-validation, and do not hand `unknown` or raw `req.body` to services.

### Choosing a schema library

Versions checked on the npm registry 2026-11-29: Zod 4.6.7, Valibot 1.5.0, TypeBox (`@sinclair/typebox` 0.34.52; a package named `typebox` is at 1.4.7).

| Library | Choose it when | Trade-off |
| --- | --- | --- |
| Zod | Default. Largest ecosystem: Fastify type providers, Hono validators, React Hook Form resolvers, OpenAPI generators, MCP SDK | Larger bundle than Valibot; method chaining |
| Valibot | Bundle size matters (browser, edge) and you control the integrations | Fewer first-party integrations; pipe-based API |
| TypeBox | You need JSON Schema as the primary artifact (Fastify's native validator, OpenAPI-first design) | Schemas are JSON Schema objects; refinements and transforms are less ergonomic |

Pick one per repository. Do not mirror a schema with a hand-written interface; derive the type.

Zod 4 specifics. Compiled and run for this document: top-level string formats `z.email()`, `z.url()`, `z.uuid()`, `z.iso.datetime()`, `z.stringbool()` and `z.prettifyError()`. Taken from Zod's published changelog and not exercised here: the `z.string().email()` method forms still work but are deprecated, `z.uuid()` enforces RFC 9562 variant bits (`z.guid()` accepts any 8-4-4-4-12 hex), `z.treeifyError()` replaces the deprecated `.format()` and `.flatten()`.

## Configuration

One module reads `process.env`, validates it, and exports a typed object. Everything else imports that object.

```ts
import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url(), // no default: a missing database must stop boot
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  ENABLE_DOCS: z.stringbool().default(false), // z.coerce.boolean() would read "false" as true
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
```

| Rule | Why |
| --- | --- |
| Fail fast at startup; name the offending variable | A misconfigured process that boots is an outage you discover later |
| No insecure production defaults | `?? "changeme"` is a skipped check |
| `z.coerce.boolean()` is wrong for flags | Any non-empty string, including `"false"`, becomes `true`; use `z.stringbool()` |
| Pass the source in (`loadEnv(source)`) | Tests supply a plain object instead of mutating `process.env` |
| Ship `.env.example` with names and no secrets | The contract is visible; nothing sensitive is committed |
| Document build-time vs runtime variables | Bundlers inline some values at build; rebuilding is not restarting |

## Serialization

Define the wire shape explicitly. Never serialize a database row or domain object by spreading it.

```ts
import { z } from "zod";

interface UserRow {
  readonly id: string;
  readonly email: string;
  readonly passwordHash: string; // must never reach a response
  readonly createdAt: Date;
  readonly deletedAt: Date | null;
  readonly balanceCents: bigint; // JSON.stringify throws on bigint
}

export const UserDtoSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  createdAt: z.iso.datetime(),
  balanceCents: z.string().regex(/^-?\d+$/), // integers as strings: no float rounding, no bigint
});
export type UserDto = z.infer<typeof UserDtoSchema>;

// The response shape is an allowlist built field by field, never a spread of the row.
export function toUserDto(row: UserRow): UserDto {
  return {
    id: row.id,
    email: row.email,
    createdAt: row.createdAt.toISOString(),
    balanceCents: row.balanceCents.toString(),
  };
}
```

| Concern | Rule |
| --- | --- |
| Dates | ISO 8601 strings in UTC; never `Date` objects or locale strings on the wire |
| `bigint` and money | Integer minor units as strings (or numbers within the safe-integer range); never floating point for money; add a currency code beside the amount |
| `undefined` | Dropped by `JSON.stringify`; model "absent" vs `null` deliberately |
| Circular references | `JSON.stringify` throws; serialize through the DTO, not the entity graph |
| Sensitive fields | An allowlist DTO leaves them out by construction; a denylist leaks the next field someone adds |
| Versioning | Additive changes only inside a version; breaking changes get a new version (see `backend-api.md`) |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Type 'undefined' is not assignable to type 'number'` on an optional property | `exactOptionalPropertyTypes` | Omit the key, or declare `prop?: number \| undefined` |
| `Object is possibly 'undefined'` on `arr[0]` | `noUncheckedIndexedAccess` | Check the element, use `.at()`, or restructure with a tuple type |
| `'X' is a type and must be imported using a type-only import` | `verbatimModuleSyntax` | `import type { X } from "..."` |
| Relative import fails at runtime but type-checks | `NodeNext` requires the `.js` extension in the specifier | Write `./file.js`, even though the source is `.ts` |
| TS5011 about the common source directory when emitting | TypeScript 6 requires an explicit `rootDir` | Set `rootDir` in `tsconfig.build.json` |
| typescript-eslint reports an unsupported TypeScript version | Peer range stops below 7 | Pin `typescript` 6.0.x for linting, or wait for the peer range to widen |
| `ENABLE_X=false` still enables the feature | `z.coerce.boolean()` | `z.stringbool()` |
| A response leaks `passwordHash` | The row was serialized directly | Build the response through an allowlist DTO function |
| `TypeError: Do not know how to serialize a BigInt` | `bigint` in a JSON payload | Convert to a decimal string in the DTO |

## Related references

- `architecture.md` — where parsing and typed values sit in the layers.
- `backend-api.md` — request/response schemas, error shape and pagination built on these rules.
- `persistence.md` — typed schema definitions and JSON columns.
- `security.md` — validation as a security control.
- `testing.md` — testing schemas, parsers and failure paths.
- `tooling-dependencies.md` — lint rules that enforce these standards (`no-floating-promises`, `no-explicit-any`).
