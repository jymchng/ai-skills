# Async Execution and Concurrency

Promises that cannot be lost, concurrency that is bounded, work that can be cancelled, and background jobs that survive a restart.

JavaScript runs your code on one thread. Concurrency here means many operations in flight, not many threads running. The failure modes are therefore unhandled rejections, unbounded fan-out, a blocked event loop, and work that nobody can stop.

## Promise handling

| Rule | Why | Enforce with |
| --- | --- | --- |
| `await` or explicitly return every promise | A floating promise's failure becomes an unhandled rejection, or silent loss | typescript-eslint `no-floating-promises`; an intentional fire-and-forget is written `void task()` with a comment saying why it is safe to lose |
| Never pass an async function where a sync callback is expected | `array.forEach(async ...)` and event handlers drop the returned promise | `no-misused-promises` |
| Independent operations run together | Sequential `await` of unrelated calls adds latencies together | `Promise.all` for all-or-nothing, `Promise.allSettled` when partial failure is acceptable |
| Do not wrap a promise in `new Promise` | Hides rejections and loses stack traces | `async`/`await`, or `util.promisify` for callback APIs |
| Treat an unhandled rejection as a crash | Node terminates on it by default; continuing in an unknown state corrupts data | Log with context, exit non-zero, let the supervisor restart; do not install a handler that swallows it |
| Errors keep their cause | A rethrown error without `{ cause }` loses the original | `throw new Error("...", { cause: error })` |

`await` in a loop is correct when each step depends on the last or when order matters; it is a bug when the iterations are independent. The reverse mistake, `Promise.all(items.map(...))` over a huge array, is the next section.

## Bounded concurrency

An external API call, a file read, a database query and a queue consumer each have a safe number in flight. Launching thousands at once exhausts sockets, rate limits and memory.

```ts
// The code blocks in this file form one module; these imports serve all of them.
import { monitorEventLoopDelay } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import pLimit from "p-limit";

// Bounded fan-out: at most `concurrency` calls in flight, every outcome collected.
export function mapConcurrent<T, R>(
  items: readonly T[],
  concurrency: number,
  work: (item: T, signal: AbortSignal) => Promise<R>,
  signal: AbortSignal,
): Promise<PromiseSettledResult<R>[]> {
  const limit = pLimit(concurrency);
  return Promise.allSettled(items.map((item) => limit(() => work(item, signal))));
}
```

| Tool | Seen (npm, 2026-11-29) | Use |
| --- | --- | --- |
| `p-limit` | 7.3.3 (Node >=20) | A simple cap around async calls; the default |
| `p-queue` | 10.0.0 (Node >=22) | A queue with concurrency, priorities, intervals and rate limits per time window |
| Hand-written worker pool | n/a | When you need back-pressure from a stream or a database cursor: pull the next item only when a worker is free |

For very large inputs (millions of items), do not materialise a promise per item up front; iterate an async generator and keep only `concurrency` items alive. Choose the number from the dependency's capacity (its rate limit, its connection pool), not from a guess, and make it configuration.

## Cancellation and timeouts

Every call to something outside the process gets a deadline and, where a caller can give up, a cancellation signal.

```ts
// A deadline and the caller's cancellation, combined.
export async function fetchJson(
  url: URL,
  options: { readonly timeoutMs: number; readonly signal?: AbortSignal | undefined },
): Promise<unknown> {
  const signals = [AbortSignal.timeout(options.timeoutMs)];
  if (options.signal !== undefined) signals.push(options.signal);
  const response = await fetch(url, { signal: AbortSignal.any(signals) });
  if (!response.ok) throw new Error(`upstream responded ${response.status}`);
  const body: unknown = await response.json();
  return body;
}

// Exponential backoff with full jitter; stops as soon as the caller cancels.
export async function retry<T>(
  operation: (attempt: number) => Promise<T>,
  options: {
    readonly attempts: number;
    readonly baseMs: number;
    readonly maxMs: number;
    readonly shouldRetry: (error: unknown) => boolean;
    readonly signal?: AbortSignal | undefined;
  },
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      const exhausted = attempt >= options.attempts;
      if (exhausted || !options.shouldRetry(error) || options.signal?.aborted === true) throw error;
      const ceiling = Math.min(options.maxMs, options.baseMs * 2 ** (attempt - 1));
      await sleep(Math.random() * ceiling, undefined, options.signal === undefined ? {} : { signal: options.signal });
    }
  }
}
```

| Rule | Detail |
| --- | --- |
| Deadline on every outbound call | `AbortSignal.timeout(ms)` for `fetch` and any API that accepts a signal; set client timeouts for database and Redis drivers |
| Propagate the caller's signal | Tie request-scoped work to the incoming request's abort so a disconnected client stops costing you |
| Combine with `AbortSignal.any([...])` | Ran on Node 25.9 in this session: a combined signal aborts with `TimeoutError` when the timeout fires. Introduced around Node 20.3; the exact minimum was not re-checked |
| Retry only what is safe | Network errors and `429`/`503` on idempotent operations; never retry a non-idempotent `POST` without an idempotency key (see `backend-api.md`) |
| Backoff with jitter | Synchronised retries from many clients recreate the outage |
| Cancelling a promise does not undo its effects | A request that was sent may still have been applied; design for that |
| Release resources on abort | Close streams, clear timers, release connections in `finally` |

The retry and bounded-fan-out helpers were run (2026-11-29): a function failing twice succeeded on the third attempt, and a limit of two in flight was never exceeded across six tasks. `fetchJson` compiled but was not exercised against a server.

## The event loop

| Symptom | Cause | Remedy |
| --- | --- | --- |
| Latency spikes across all requests | Synchronous CPU work (large `JSON.parse`, regex backtracking, crypto, compression, sorting big arrays) | Move to a worker thread (`node:worker_threads`, or `piscina` 5.3.x as a pool), chunk the work, or stream |
| Memory growth with large files | Buffering whole files or responses | Use streams and `stream/promises` `pipeline`, which also propagates errors and cleans up |
| `fs.*Sync` in a request path | Blocks the loop for the I/O duration | Async APIs, or do it once at startup |
| Catastrophic regex on user input | Nested quantifiers | Bound input length, use a linear-time approach, or a safe-regex lint rule |

Measure before reaching for threads: Node's `monitorEventLoopDelay` gives a histogram you can export as a metric.

```ts
// Event-loop health: p99 delay in milliseconds, reset every window.
export function watchEventLoop(report: (p99Ms: number) => void, windowMs = 10_000): () => void {
  const histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();
  const timer = setInterval(() => {
    report(histogram.percentile(99) / 1e6);
    histogram.reset();
  }, windowMs);
  timer.unref();
  return () => {
    clearInterval(timer);
    histogram.disable();
  };
}
```

## Graceful shutdown

A deploy sends `SIGTERM`. The process should stop accepting work, finish what is in flight, release resources, and exit within a bounded time, because a supervisor will kill it after its own grace period.

```ts
// Graceful shutdown: stop accepting work, drain, release resources, bound the whole thing.
export function installShutdown(
  stopAccepting: () => Promise<void>,
  releases: readonly (() => Promise<void>)[],
  options: { readonly timeoutMs: number; readonly onError: (error: unknown) => void },
): void {
  let started = false;
  const run = async (): Promise<void> => {
    if (started) return;
    started = true;
    const deadline = setTimeout(() => process.exit(1), options.timeoutMs);
    deadline.unref();
    try {
      await stopAccepting();
      for (const release of releases) await release();
      process.exitCode = 0;
    } catch (error) {
      options.onError(error);
      process.exitCode = 1;
    }
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      void run();
    });
  }
}
```

Order matters: stop the listener first (and fail the readiness probe so the balancer stops routing), then drain in-flight requests and jobs, then close the database pool and other clients. Set the shutdown timeout below the orchestrator's grace period. In a container, run the process as PID 1 through an init (or make sure your entry point forwards signals) or the signal never arrives.

## Background jobs

Fire-and-forget is acceptable only for work you can afford to lose. Anything with a business consequence (email, billing, provisioning, webhooks sent, files processed) needs a durable job: persisted before it is acknowledged, retried on failure, observable, and recoverable after a crash.

| Option | Versions seen (2026-11-29) | Durability | Needs | Choose it when |
| --- | --- | --- | --- | --- |
| In-process timer / `setTimeout` / in-memory queue | built-in | None: lost on restart | Nothing | Cache refresh, metrics flush, anything you can lose |
| PostgreSQL-backed queue: `pg-boss`, `graphile-worker` | 12.40.0 (Node >=22.12), 0.18.0 (Node >=22.18) | Same database and transaction as your data | A long-running worker process; Postgres | You already run Postgres, volume is moderate, and you want to enqueue in the same transaction as the business write |
| Redis-backed queue: `bullmq` | 6.7.10 | Redis persistence settings decide | Redis; a worker process | High throughput, delayed and repeatable jobs, rate-limited queues, a mature dashboard ecosystem |
| Managed durable-execution services: Inngest, Trigger.dev | `inngest` 4.27.0, `@trigger.dev/sdk` 4.8.10 | Provider-managed | An account; HTTP endpoint or provider runtime | Serverless deploys with no worker process; multi-step workflows with retries and observability |
| Cloud queues (SQS, Cloud Tasks, Cloudflare Queues, NATS, RabbitMQ) | n/a | Provider-managed | The provider's infrastructure | You are already on that platform; Workers deployments use Cloudflare Queues (see `deploy-cloudflare-workers.md`) |
| Platform schedulers (cron triggers, scheduled workflows) | n/a | Provider-managed | An authenticated endpoint or handler | Periodic sweeps; combine with a queue for per-item retries |

Decision rule: lose-able work stays in process; otherwise prefer the least infrastructure that survives your deploy model. A long-running service with Postgres: a Postgres-backed queue. Serverless or edge with no worker process: a managed service or the platform's queue. Redis already operated, or throughput and scheduling features needed: BullMQ. Do not stand up a queue for work that has no retry or durability requirement.

Designing a job, whatever the engine:

| Requirement | Detail |
| --- | --- |
| Idempotent | Delivery is at-least-once; running twice must equal running once. Key the effect on a stable id and write with a unique constraint or upsert |
| Retries with backoff | Bounded attempts, exponential backoff with jitter, and a dead-letter state a human can inspect and replay |
| Timeout | Every job has a maximum runtime; a hung job must free its slot |
| Concurrency limit | Per queue and per downstream dependency |
| Small, typed payload | Pass ids, not whole objects; validate the payload with a schema when the job starts |
| Tenant context | Pass the tenant id explicitly and re-check it; a job has no session |
| Observable | Log start, end, attempt, duration and outcome with the job id; alert on queue depth and failure rate |
| Atomic with the data change | Enqueue in the same database transaction (transactional outbox) or you can commit without a job, or a job without the commit |
| Recoverable | A documented procedure to retry, replay or purge failed jobs |

The transactional outbox, when the queue is not in your database: write the event to an `outbox` table in the same transaction as the change, and have a relay publish unsent rows and mark them sent (publishing may repeat, so consumers deduplicate). Multiple scheduler instances need a lock (a PostgreSQL advisory lock is enough) so a periodic job runs once per tick, not once per replica.

## Alternatives and trade-offs

| Decision | Option | Cost | Rule |
| --- | --- | --- | --- |
| Concurrency cap | `p-limit` per call site | Limits are local; two modules can still overload one dependency | A shared limiter per dependency for the real cap |
| Parallel CPU work | Worker threads / `piscina` | Serialisation cost, more memory | Only after measuring loop delay |
| Queue vs direct call | Durable job | Infrastructure and an eventual-consistency story | Use when failure must not lose the work |
| Retry in app vs in the queue | Queue-level retries | Retries invisible to your code unless logged | Prefer queue retries for jobs; app retries for single outbound calls |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `UnhandledPromiseRejection` crashes the process | A floating promise, or `async` passed to `forEach` | Await it, or `void` it with an explicit catch where loss is acceptable; enable the lint rules |
| Memory spikes processing a large list | `Promise.all` over all items | Bound with a limiter or an async iterator |
| Requests hang during an upstream outage | No timeouts | `AbortSignal.timeout` on every outbound call; set driver timeouts |
| Retries make an outage worse | No jitter, no cap | Full jitter, a maximum, and a circuit-breaker or load-shedding path |
| Job ran twice and charged twice | At-least-once delivery without idempotency | Unique key on the effect; check before acting |
| Deploys drop in-flight requests | No signal handling, or no readiness failure before close | Install the shutdown handler; fail `/ready` first |
| Scheduled job runs on every replica | No leader or lock | Advisory lock, or a single scheduler (platform cron) |
| Periodic job stops silently | A rejected promise inside a bare `setInterval` | Wrap the body in a handler that logs failures, or use a scheduler with monitoring |

## Related references

- `backend-api.md` — idempotency keys, webhook handling and request timeouts.
- `persistence.md` — transactions, row locking and advisory locks used by queues.
- `security.md` — resource-exhaustion limits and webhook verification.
- `architecture.md` — workers and consumers as additional entry points sharing application modules.
- `deploy-cloudflare-workers.md`, `deploy-wasmer.md` — what background execution each platform supports.
- `performance.md` — measuring event-loop delay and throughput.
