# Performance

Measure first, change one thing, measure again. Latency percentiles, event-loop delay and database time are facts; "this feels slow" and "this should be faster" are not.

Nothing in this skill's templates is tuned for throughput on purpose. The defaults are chosen for correctness and clarity; performance work starts from a baseline you recorded, not from an assumption.

## Workflow

1. **State the goal as a number** — "p99 of `GET /projects` under 150 ms at 200 concurrent connections", not "faster".
2. **Reproduce on the built artefact** (`pnpm build && node dist/...` with `NODE_ENV=production`), not `tsx watch`. Development servers add transpilation, source maps and verbose logging.
3. **Record the baseline** (command, commit, dataset size, machine, result) in `docs/performance.md`.
4. **Find the bottleneck with a profiler or query plan** before editing code.
5. **Change one thing**, re-run the identical workload, keep the change only if the number moved by more than run-to-run noise (repeat at least three times).
6. **Write a regression check** if the number matters: a k6 threshold or a budget in CI that compares against the recorded baseline.

## What to measure

| Concern | Backend | Frontend |
| --- | --- | --- |
| Throughput | Requests per second at a fixed concurrency | — |
| Latency | p50, p95, p99 (never only the mean) | Time to first byte, LCP |
| Responsiveness | Event-loop delay (`perf_hooks.monitorEventLoopDelay`) | INP, long tasks |
| Stability | Error rate and timeouts under load | CLS |
| Memory | Heap and RSS over a soak run; look for a rising floor | Heap in long sessions |
| CPU | `--cpu-prof` flame graph | Main-thread profile |
| Database | Slow query log, `EXPLAIN (ANALYZE, BUFFERS)`, pool wait time | — |
| Dependencies | External call latency and retry volume | Request waterfall |
| Payload | Serialisation time, response size | JS bundle size per route, image weight |

Event-loop delay is the early warning for backend trouble: p99 delay climbing before throughput drops means synchronous work (large `JSON.stringify`, sync crypto, regex backtracking) is blocking every request.

## Tools

| Tool | Use it for | Notes |
| --- | --- | --- |
| `autocannon` (npm, 9.0.0) | Quick HTTP load from the same toolchain | `npx autocannon -c 64 -d 30 http://localhost:3000/health`. Good for smoke baselines. |
| `k6` (v2.4.0) | Scripted scenarios, thresholds, CI gates | Scenarios are JavaScript; `thresholds` fail the run. Best when you need a regression gate. |
| `oha` (v1.17.0) | Simple fast load with a live latency histogram | `oha -z 30s -c 64 http://localhost:3000/health`. |
| `node --cpu-prof`, `--heap-prof` | Where CPU time and allocations go | Open the profile in Chrome DevTools or `speedscope`. |
| `EXPLAIN (ANALYZE, BUFFERS)` | Why a query is slow | Check row estimates against actuals and sequential scans on large tables. |
| Lighthouse / `@lhci/cli` (0.16.1) | Frontend lab metrics and budgets | Lab numbers; confirm with field data (Core Web Vitals) when you have it. |
| Playwright traces | Network waterfall and render timing in a real browser | Use for user-journey timing. |

Versions verified against the npm registry and GitHub releases on 2026-11-29. Load generators fight the server for CPU: run them on a different machine or at least pin them to different cores, and warm the service up (a short unrecorded run) before measuring.

## Likely culprits, in order of how often they matter

| Cause | Symptom | Fix |
| --- | --- | --- |
| N+1 or unbounded queries | Latency grows with data size | Join or batch; paginate with a maximum page size; select only needed columns |
| Missing or unused index | Sequential scan in `EXPLAIN` | Add the index the measured query pattern needs (leading with the tenant column) |
| Pool too small or too large | Requests wait for a connection, or the database saturates | Size from measured concurrency and database limits; set timeouts |
| Synchronous work on the loop | Event-loop delay spikes | Stream, chunk, or move to a worker thread |
| Verbose logging in hot paths | CPU in the logger | Log at `info`, sample debug output, use structured serialisation |
| Serialising large object graphs | Time in `JSON.stringify` | Declare response schemas so the framework can use a compiled serialiser; return less |
| No timeouts on outbound calls | Tail latency tracks the slowest dependency | Deadline per call, bounded retries with backoff, circuit-break known-bad dependencies |
| Cold starts (serverless) | First request slow | Smaller bundle, lazy-load rarely used modules, measure cold and warm separately |

## Caching

Do not add a cache until a profile shows a hot path whose result can be stale. When you do:

- Decide the staleness the product accepts, and the invalidation trigger, before writing code.
- Include the tenant in every key; a cache without tenant scoping is a data leak.
- Set a TTL and a size bound; add stampede protection (single-flight or request coalescing) for expensive keys.
- Never use a per-process cache for data that must agree across instances.
- Cheaper first: HTTP `Cache-Control` and `ETag`, then a database index, then a shared cache.

## Frontend

Track Core Web Vitals (LCP, INP, CLS) and a per-route bundle budget. Typical wins: code-split routes, lazy-load below-the-fold components, size images and serve modern formats, avoid shipping server-only libraries, reduce hydration cost by rendering static content on the server. Enforce a budget in CI with Lighthouse CI only on a stable runner; shared CI machines are noisy, so compare against a recorded baseline with tolerance rather than an absolute number. This skill ships no frontend template, so the budget tooling is yours to add.

## Baselines and regressions

```markdown
## GET /api/v1/projects — baseline 2026-11-29
Commit: <sha> · Node: <version> · Dataset: 10k projects · Machine: <cpu, ram>
Command: autocannon -c 64 -d 30 http://localhost:3000/api/v1/projects?limit=50
Result: 4 200 req/s · p50 12 ms · p95 31 ms · p99 58 ms · errors 0
```

A regression is a measured change beyond noise, reproduced three times. Keep old baselines; deleting them removes your only evidence.

## Alternatives and trade-offs

| Tool | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| autocannon | One `npx`, scriptable from Node | Fewer scenario features | Quick local baselines |
| k6 | Scenarios, thresholds, cloud and CI integration | Separate binary, its own JS runtime (no Node APIs) | You need pass/fail load gates |
| oha | Tiny, fast, readable output | No scripted flows | A single-endpoint check |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Numbers differ wildly between runs | Noisy machine, no warmup, load generator on the same cores | Warm up, pin cores, repeat three times |
| Great throughput, awful p99 | Event-loop blocking or GC pauses | Profile; check loop delay and heap |
| Fast locally, slow in production | Network distance, pool limits, cold starts, different dataset | Measure in a production-like environment with realistic data |
| Cache made it faster but wrong | Missing invalidation or tenant in key | Remove it until invalidation is designed |
| Memory climbs forever | Leak or unbounded in-process cache | Heap profile across a soak run; bound every cache |

## Related references

- `persistence.md` — query patterns, indexes, pooling.
- `async-concurrency.md` — event loop, concurrency limits, worker threads.
- `backend-api.md` — pagination limits and response schemas.
- `frontend.md` — bundle, hydration and rendering decisions.
- `tooling-dependencies.md` — pino and OpenTelemetry for the data you measure with.
- `deploy-cloudflare-workers.md` — Workers limits that change what is worth optimising.
