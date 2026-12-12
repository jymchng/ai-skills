# Architecture — plan from the evidence

Turn the research into a plan, not a new set of guesses. Every decision should cite the
evidence that produced it.

## Decide

- Route structure and rendering model per route (server, client, static, streaming).
- Server/client component boundaries and where data is fetched.
- Data fetching, caching and invalidation; the API abstraction and its mock boundary.
- State management and URL/query state.
- Shared components and where they are consumed.
- Error boundaries, loading boundaries, not-found handling.
- Auth and session handling, if the reference has it.

## Output

`07-architecture/architecture.md`, containing a route table with rendering model, components
and data source, plus the boundary decisions and the risks that implementation must verify.
Then `rw.py gate architecture`.

Architecture is a research phase: it must not create application files. Prototypes and
experiments belong in a scratch directory outside the target, or wait until bootstrap.

## Failure modes

- Re-planning the route list from memory instead of from the registered routes.
- Choosing a library "because it is popular" with no recorded decision or version check.
