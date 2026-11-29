# Frontend Engineering

Component structure, state placement, data fetching, accessibility and performance rules for the browser side of a TypeScript application.

This skill gives **guidance only** for frontends; it ships no browser-application template. Generate the project with the framework's own scaffolder, then apply the standards in `typescript-standards.md` and the checks below. A separate `webapp-project` skill in the same repository ships a Next.js template if you want a full-stack starting point; nothing here depends on it.

## Choosing the framework

| Need | Reasonable choices | Decide on |
| --- | --- | --- |
| Interactive SPA behind a login | React, Vue, Svelte, Solid with a bundler such as Vite | Team skill, ecosystem (component libraries, data tooling), hiring |
| Server-rendered or static content with SEO | A meta-framework: Next.js, React Router framework mode, TanStack Start, SvelteKit, Nuxt, Astro | Rendering model (static, SSR, streaming, islands), where server code runs, data-loading model, deploy target support |
| Mostly content with islands of interactivity | Astro | Ships less JavaScript by default |

Choose for the requirements, not popularity. In an existing project, follow its established router and data-loading pattern rather than mixing two. Meta-frameworks and their deploy adapters change quickly: check the current version's support for your hosting target (and for features like middleware, streaming, image optimisation) before committing, and do not assume a feature works in every deployment mode.

## Components

| Rule | Why |
| --- | --- |
| One responsibility per component; extract when it grows past what a reader holds in mind | Large components hide state and effects |
| Separate data access and business logic from presentation when it is reused or tested alone | A presentational component takes plain props and is trivially testable |
| Prefer composition (children, slots, small parts) over configuration flags | A prop list that keeps growing is a missing abstraction |
| Do not create a "reusable" component for a single use | Premature abstraction costs more than duplication |
| Keep derived data derived | Compute from state during render; do not mirror it into more state with an effect |
| Colocate state with its only consumer; lift it only when two components need it | Global state is the hardest to reason about |
| Type props with `readonly` interfaces; no `any` | Same standards as server code |

## State management

Choose by the kind of state, not by a favourite library.

| State | Home | Typical tool |
| --- | --- | --- |
| Local UI (open/closed, input draft) | The component | Framework state primitives |
| Navigational (filters, tab, page) | The URL | Router search params; shareable and survives refresh |
| Server data (anything fetched) | A server-state cache | TanStack Query (5.108.x on npm, 2026-11-29) or the framework's data loaders |
| Shared client-only (theme, cart draft, wizard) | A small store | Zustand (5.1.x) or the framework's context/store |
| Forms | A form library plus the same schema as the server | React Hook Form (7.92.x) with `@hookform/resolvers` (7.0.x) and Zod; or the framework's form primitives |
| Complex multi-step flows | An explicit state machine | When illegal transitions are the bug source; not by default |

Never copy server data into a client store "to share it"; the cache is already shared. Two copies drift.

## Data fetching

Every fetched view has four states, and the type should make them unrepresentable together:

```ts
import { z } from "zod";

// One value that cannot be both "loading" and "has data".
export type AsyncState<T> =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly error: Error }
  | { readonly status: "empty" }
  | { readonly status: "ready"; readonly data: T };

export function toState<T>(query: {
  readonly isPending: boolean;
  readonly error: Error | null;
  readonly data: readonly T[] | undefined;
}): AsyncState<readonly T[]> {
  if (query.isPending) return { status: "loading" };
  if (query.error !== null) return { status: "error", error: query.error };
  if (query.data === undefined || query.data.length === 0) return { status: "empty" };
  return { status: "ready", data: query.data };
}

// A query-key factory keeps invalidation precise and typo-proof.
export const projectKeys = {
  all: ["projects"] as const,
  list: (filters: { readonly status?: string }) => [...projectKeys.all, "list", filters] as const,
  detail: (id: string) => [...projectKeys.all, "detail", id] as const,
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`API request failed with ${status} (${code})`);
  }
}

const ProblemSchema = z.object({ code: z.string().default("unknown") });

// Types describe; schemas verify. Parse the response, do not just cast it.
export async function apiGet<S extends z.ZodType>(
  baseUrl: string,
  path: string,
  schema: S,
  signal?: AbortSignal,
): Promise<z.infer<S>> {
  const response = await fetch(new URL(path, baseUrl), {
    headers: { accept: "application/json" },
    ...(signal === undefined ? {} : { signal }),
  });
  if (!response.ok) {
    const problem = ProblemSchema.safeParse(await response.json().catch(() => ({})));
    throw new ApiError(response.status, problem.success ? problem.data.code : "unknown");
  }
  const body: unknown = await response.json();
  return schema.parse(body);
}
```

This compiles under the strict set with Zod 4.6.7 and Node's `fetch` types (2026-11-29). It was not exercised against a server or a React runtime. The `toState` input shape mirrors what TanStack Query exposes (`isPending`, `error`, `data`) but does not import it, so confirm the fields against the version you install.

| Rule | Detail |
| --- | --- |
| Share the contract with the server | Derive client types from the server's Zod schemas (same repository) or generate them from OpenAPI (`openapi-typescript` 7.13.x with `openapi-fetch` 0.17.x). Either way, validate responses at the boundary when the server is not under your control |
| Cancel stale requests | Pass the query's `signal` into `fetch` so navigation away stops the request |
| Configure freshness deliberately | `staleTime`, `gcTime`, refetch-on-focus per query; defaults rarely match a given screen |
| Invalidate precisely | Use the key factory; invalidate the narrowest key that changed |
| Optimistic updates | Snapshot, update, roll back on error, then invalidate to reconcile |
| Handle the three non-success states | Loading skeleton, error with a retry action, and an empty state that explains what to do next |
| Server errors map to UI by `code` | The error model in `backend-api.md` gives a stable `code`; never parse `detail` text |
| Do not trust the client for authorization | Hiding a button is a courtesy; the server decides |

## Accessibility

Treat accessibility as a requirement with tests, not a final polish.

| Area | Rule |
| --- | --- |
| Semantics | Use the native element first (`button`, `a`, `label`, `table`, landmarks); add ARIA only to fill a gap native HTML cannot, never to patch wrong markup |
| Keyboard | Everything operable by keyboard, a visible focus indicator, logical tab order, no focus traps outside modals |
| Focus management | Move focus into dialogs and back on close; announce route changes; restore focus after destructive actions |
| Forms | Every control has a programmatically associated label; errors are linked (`aria-describedby`) and announced; do not rely on placeholder text |
| Colour and contrast | Meet the WCAG contrast ratios; never convey meaning by colour alone |
| Motion | Respect `prefers-reduced-motion` |
| Names and text | Meaningful link and button names; text alternatives for informative images, empty alt for decorative ones |

Automate what can be automated and review the rest by hand: `eslint-plugin-jsx-a11y` (6.10.x) for React markup, an axe engine in component or end-to-end tests (`@axe-core/playwright` 4.14.x), and a manual keyboard and screen-reader pass for critical flows. Automated checks catch a minority of issues; they do not certify accessibility.

## Performance

Measure first. Do not add memoisation, lazy loading or caching layers without a measurement showing the problem.

| Concern | Measure with | Typical remedy |
| --- | --- | --- |
| Core Web Vitals (LCP, INP, CLS) | Lighthouse, field data (real-user monitoring), the browser's performance panel | Fix the largest contributor shown, not a checklist |
| Bundle size | The bundler's analyzer, a size budget enforced in CI | Route-level code splitting, remove or replace heavy dependencies, import only what you use |
| Rendering cost | The framework's profiler | Reduce work per render, virtualise long lists, avoid derived-state effects |
| Network waterfalls | The network panel, traces | Fetch in parallel, preload critical data, avoid request chains started inside effects |
| Images and fonts | Lighthouse, network panel | Modern formats, responsive sizes, explicit dimensions, `font-display`, subsetting |
| Hydration cost (SSR) | Framework profiling | Ship less client JavaScript for static regions; stream; defer non-critical islands |
| Caching | Response headers and CDN analytics | Immutable fingerprinted assets, sensible `Cache-Control`, private for authenticated data |

Set a budget (bundle size, LCP) and fail CI when it regresses; a one-off optimisation decays without one.

## Alternatives and trade-offs

| Decision | Option A | Option B | Rule |
| --- | --- | --- | --- |
| Server state | TanStack Query | Framework loaders and actions | Loaders when the framework owns data flow and mutations; a query library when you have a client-heavy app or need its cache semantics |
| Client store | Zustand | Context plus reducer | Context for low-frequency state; a store when many components update often |
| API client | Generated from OpenAPI | Hand-written plus Zod parse | Generated when the spec is the source of truth; hand-written for a few endpoints |
| Forms | Form library + shared Zod schema | Native form actions with server validation | Native in progressively-enhanced meta-frameworks; a library for rich client-side forms |
| Rendering | Client-side SPA | Server-rendered or static | SPA for authenticated apps; server rendering when SEO or first paint matters |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Screen flashes stale data after a mutation | Cache not invalidated, or optimistic update never reconciled | Invalidate the affected key; refetch after the optimistic write |
| Same data differs in two components | Server data copied into local state | Read from the cache in both |
| Effect runs forever | A dependency recreated every render | Stabilise the dependency, or remove the effect by deriving the value |
| Hydration mismatch warnings | Server and client render differently (dates, random ids, `window` access) | Make the first render deterministic; read browser-only values after mount |
| Type says `User`, runtime crashes on a missing field | Response cast, not parsed | `schema.parse` the response |
| Layout shifts as images load | No intrinsic dimensions | Set width and height or an aspect ratio |
| Keyboard users cannot reach a control | A clickable `div` | Use a `button` or `a` |
| Bundle grew unnoticed | No budget | Add a size check in CI and review the analyzer output |

## Related references

- `typescript-standards.md` — strict flags, schemas and DTOs shared across client and server.
- `backend-api.md` — the error shape and pagination the client consumes.
- `security.md` — XSS, CSRF, cookie and token-storage rules for browser applications.
- `testing.md` — component, end-to-end and accessibility test strategy.
- `performance.md` — measurement methodology and budgets.
- `architecture.md` — choosing between a SPA, a meta-framework and a backend-only service.
