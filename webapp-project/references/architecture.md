# Architecture

How a `webapp-project` application is structured, why the boundaries sit where they do, and how a request moves through it.

The template is a **Next.js 15 App Router** application with **React Server Components** as the default, **Better Auth** for identity, **Drizzle + PostgreSQL** for data, and **TanStack Query** for the small amount of client state that cannot live on the server. Everything in this document assumes that stack; see `tooling.md` for versions and scripts.

## Core principles

| Principle | Rule in practice |
| --- | --- |
| Server first | Every new component is a Server Component until it needs interactivity, a browser API, or client-only state. |
| One validation boundary | Environment variables, route inputs, form payloads and webhook bodies are all validated with `zod` before use. |
| Tenant isolation by construction | A tenant (`organisation`) identifier is part of the data-access signature, not something a caller may forget. |
| Colocate by feature | A feature owns its route segment, its server functions, its components and its tests. |
| No hidden globals | No module-level `let` holding request data, no shared server `QueryClient`, no shared DB connection in a client component. |
| Fail loudly at boot | A missing secret crashes `pnpm dev` immediately instead of producing a 500 on the first user request. |

## Repository layout

```
src/
  app/                      route segments (only routing concerns)
    (auth)/                 sign-in, sign-up — no session guard
    (dashboard)/            authenticated application shell
      [orgSlug]/            tenant-scoped segments
    api/                    route handlers (auth, projects REST, Stripe webhook)
    dashboard/              post-sign-in redirect target
    layout.tsx              root layout: providers, fonts, metadata
    loading.tsx             route-level loading UI
    error.tsx               route error boundary
    not-found.tsx           404
  components/
    ui/                     shadcn/ui primitives (generated, styled)
    <feature>/              feature components (+ co-located stories, tests)
  db/
    index.ts                pooled client, drizzle instance
    schema/                 table definitions, one file per domain
    relations.ts            drizzle relations
    seed.ts                 idempotent local fixtures
    migrations/             generated SQL, committed
  lib/
    env.ts                  validated environment
    utils.ts                cn, formatDate, formatCurrency
    query-client.ts         QueryClient factory + browser singleton
    query-keys.ts           hierarchical cache-key factory
    schemas/                zod contracts shared by actions, routes and forms
  server/
    actions/                "use server" mutations
    services/               tenant-scoped repositories (reads and writes)
    auth/                   Better Auth config, session and authorisation helpers
    billing/                plan catalogue, Stripe provider, webhook orchestration
  styles/globals.css        Tailwind entry point
  instrumentation.ts        Sentry registration per runtime (opt-in)
  test/msw/                 MSW handlers and server for tests
  types/                    shared domain types
tests/setup.ts              Vitest global setup (jsdom, MSW, jest-dom)
e2e/                        Playwright specs
```

Rules that keep the layout honest:

- `src/app/**` may import from `src/components`, `src/lib`, `src/server`. It must not contain SQL.
- `src/server/**` may import from `src/db`, `src/lib`. It must not import React components.
- `src/lib/**` is framework-agnostic and has no side effects on import, except `env.ts` validation.
- `src/db/**` is the only place that talks to PostgreSQL.

## Rendering model

| Need | Use | Why |
| --- | --- | --- |
| Read data, render markup, no interaction | Server Component (`async` function) | Zero client JS, direct DB access, no waterfall. |
| Click handlers, `useState`, `useEffect`, browser APIs | Client Component (`"use client"`) | Only place React hooks for interactivity run. |
| Mutation triggered by a form or button | Server Action in `src/server/actions` | Avoids a hand-rolled API route and keeps validation server-side. |
| Third-party HTTP call from a browser (Stripe.js) | Client Component with a published key | Secret keys must never reach the bundle. |
| Streaming a slow section | `<Suspense>` + `loading.tsx` | The shell paints immediately. |

A Client Component boundary is a **leaf**. Placing `"use client"` on a layout turns the whole subtree into client code and silently disables RSC data fetching for every page below it.

## Request lifecycle

1. **Layout guard** — there is deliberately **no middleware**: the first authenticated layout calls `requireSession()`, which redirects to `/sign-in?next=<path>` before any protected subtree renders. A matcher-based proxy drifts from the route table; a layout cannot protect a segment it does not wrap.
2. **Route segment resolution** picks the layout chain (`app/layout.tsx` → group layout → `[orgSlug]/layout.tsx`). Layouts run once per segment and are **not** re-rendered on navigation between siblings, so they must not depend on `searchParams`.
3. **Server Component render** calls a service from `src/server/services`, which validates input, resolves the tenant, and reads through Drizzle.
4. **Streaming** flushes the shell; suspended sections resolve as their promises settle.
5. **Hydration** hands dehydrated React Query state to the client boundary, which continues from the same data the server rendered.
6. **Server Actions** invoked from the page re-validate with the same `zod` schema, mutate inside a transaction, then `revalidatePath`/`revalidateTag` (or invalidate a query key) so both caches agree.

## Multi-tenancy

| Decision | Choice | Consequence |
| --- | --- | --- |
| Tenant identifier in URLs | `/[orgSlug]/...` | Shareable links, cacheable per tenant, trivially scoped queries. |
| Membership lookup | `orgSlug` → membership row → role | Role travels with the request; never trust a client-supplied role. |
| Query scoping | Every repository function takes `organisationId` as its first argument | A missing filter fails type-checking instead of leaking rows. |
| Cross-tenant reads | Forbidden outside a deliberate admin scope | Admin paths are named `*AsAdmin` and audited. |
| Caching | Keys always prefixed by tenant (`queryKeys.projects.all` includes the slug) | Invalidating one tenant cannot flush another's data. |

A tenant mismatch must return **404**, not 403: a 403 confirms the resource exists.

## Caching layers

| Layer | Scope | Invalidate with |
| --- | --- | --- |
| Next.js request memoisation | One render pass | Automatic (per-request `fetch`/`cache`) |
| Data cache (`unstable_cache`, `revalidateTag`) | Across requests | `revalidateTag("projects:<orgSlug>")` after a mutation |
| Full route cache | Static segments | `revalidatePath` from a Server Action |
| React Query cache | Browser tab | `queryClient.invalidateQueries({ queryKey: queryKeys.projects.* })` |
| CDN | Public assets, marketing pages | Deploy or explicit purge |

Rule: **one mutation invalidates every layer it touched**. A Server Action that writes a project calls `revalidatePath`, and the calling client hook invalidates the matching query key. Missing either half produces the classic "updated in the list, stale in the detail view" bug.

## Error and empty states

| File | Purpose | Notes |
| --- | --- | --- |
| `error.tsx` | Render errors for a segment | Must be a Client Component; show a retry that calls `reset()`. |
| `global-error.tsx` | Root layout failures | **Not shipped** — add it yourself once Sentry is wired: it must render its own `<html>`/`<body>` and is the only place a root-layout crash can be reported. |
| `not-found.tsx` | 404 for `notFound()` | Used for tenant mismatches and missing records. |
| `loading.tsx` | Skeleton for the segment | Prefer per-section `<Suspense>` for long pages. |

Error objects crossing a Server Action boundary are sanitised: throw a typed error, return `{ ok: false, error }` for expected validation failures, and never leak a Drizzle/Postgres message to the browser.

## Adding a feature

1. Add tables to `src/db/schema/<domain>.ts` (re-export from `schema/index.ts`), then `pnpm db:generate` and review the SQL.
2. Add a query in `src/server/services/<feature>.ts` that takes `organisationId` first.
3. Add mutations in `src/server/actions/<feature>.ts` with a `zod` schema and a permission check.
4. Add the route segment under `src/app/(dashboard)/[orgSlug]/<feature>/`.
5. Add cache keys to `src/lib/query-keys.ts` if the client will read the data.
6. Add a unit test beside the service, an integration test for the action, and an e2e journey if the flow is user-critical.

Skipping step 1 in favour of `pnpm db:push` is acceptable only on a throwaway local database; generated-and-committed migrations are what production runs.

## Related references

- `database.md` — schema, migrations, query patterns.
- `state-management.md` — server/client state split and cache keys.
- `auth.md` — session resolution used by the proxy and layouts.
- `security.md` — headers, CSP and the trust boundaries this layout creates.
- `deployment.md` — how the standalone build is shipped.
