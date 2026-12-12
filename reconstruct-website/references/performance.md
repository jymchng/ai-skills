# Performance — inspect, don't optimise blindly

Look for unnecessary client components, unnecessary JavaScript, unoptimised images, missing
caching, chatty queries, oversized bundles and layout shifts. Use the framework's built-in
capabilities rather than hand-rolled workarounds.

## Check

- How much of each route is a client component, and why.
- Image formats, sizes, responsive sources and lazy loading.
- Font loading and layout shift.
- Query waterfálls, duplicate fetches and caching behaviour.
- Bundle contents: what large dependency arrived with which feature.
- Cumulative layout shift from late-loading media or fonts.

Record measurements where you can (bundle sizes, Lighthouse or equivalent scores) and the
changes you made. Do not claim a score you did not measure.

## Output

`19-performance/performance.md`. Then `rw.py gate performance`.

## Failure modes

- "Optimised" with no before/after numbers.
- Converting everything to a client component to make an interaction easier, then calling the
  result performance work.
