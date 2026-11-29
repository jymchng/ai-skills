# Background Jobs and Scheduling

The infrastructure `subscriptions-and-tagging.md` and `invoicing.md` assume exists — scheduled sweeps and async, retryable, idempotent work — for a template that otherwise has none.

Nothing under `template/` runs a cron, a queue or a worker process today. That is fine for the bundled example (nothing in it needs deferred work), and it is the first thing that stops being fine the moment subscription renewals, trial expiry, payment retries or invoice generation are in scope.

## Two different problems

Do not reach for one generic "queue" for both of these — they have different failure modes and different right-sized tools.

| Shape | Example | What it needs |
| --- | --- | --- |
| **Scheduled sweep** | "Find every subscription whose trial ends today" | A trigger that fires on a schedule, nothing more — the job itself queries for *what* to act on. |
| **Triggered async work** | "A webhook just fired; send a confirmation email and generate an invoice PDF without making the webhook response wait for either" | A unit of work handed off per-event, with retries, backoff and a dead-letter path when it keeps failing. |

Reach for a queue for the second shape. Reach for cron for the first. A sweep modelled as "a queue job that re-enqueues itself every five minutes" is a queue pretending to be a cron and inherits none of cron's simplicity.

## Recommendation for this stack

| Need | Tool | Why |
| --- | --- | --- |
| Scheduled sweep | Host-native cron hitting an authenticated route handler (Vercel Cron, or a scheduled GitHub Actions workflow calling the same route on any other deploy target) | Zero new infrastructure, works identically on every target in `deployment.md`, and the job itself is just a function — testable without the scheduler. |
| Triggered async work with retries | **Inngest** or **Trigger.dev** | Both are TypeScript-native, designed around serverless/Next.js (no long-running process to operate), have a local dev story (replay failed runs, inspect a run's timeline), and a free tier that covers a template-sized app. Either is the right default; pick based on whichever's dashboard/DX the team prefers — they solve the same problem. |
| Triggered async work, already running a long-lived process | **BullMQ** + Redis | Only worth it if something else in the stack already forces a long-running Node process (a WebSocket server, say) and the Redis instance is already being operated for another reason. Otherwise this is an extra piece of infrastructure (a worker process that must stay alive, a Redis instance to provision and monitor) that Inngest/Trigger.dev avoid entirely on a serverless deploy target. |
| Already deep in one cloud | SQS + Lambda, or Cloud Tasks | Only pick this if the rest of the deployment is already that cloud's native stack — otherwise it is vendor lock for no benefit over Inngest/Trigger.dev. |
| No retry/backoff requirement at all | No queue — call the function inline, or `after()` (Next.js's post-response callback) | A queue bought "just in case" is a dependency and an operational surface with nothing to show for it. Add one when a job actually needs to survive a crash mid-run or retry on failure, not before. |

## The authenticated cron-endpoint pattern

```ts
// src/app/api/cron/[job]/route.ts
import { env } from "@/lib/env";
import { JOBS } from "@/server/jobs";

export async function POST(request: Request, { params }: { params: Promise<{ job: string }> }) {
  const auth = request.headers.get("authorization");
  if (auth !== `Bearer ${env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { job } = await params;
  const handler = JOBS[job as keyof typeof JOBS];
  if (!handler) return new Response("Unknown job", { status: 404 });

  const result = await handler();
  return Response.json(result);
}
```

An unauthenticated cron endpoint is a public "re-run this job right now" button — anyone who finds the URL can trigger a subscription-expiry sweep or a renewal run on demand. `CRON_SECRET` is a server-only environment variable, declared through the same three-places rule as everything else in `src/lib/env.ts`. Vercel Cron sends it as `Authorization: Bearer <value>` automatically once configured in `vercel.json`; a GitHub Actions cron workflow sends the equivalent header explicitly in its `curl` step.

**Idempotency is non-negotiable.** A cron that fires twice (the host retried a slow response, someone re-triggers it, a deploy overlaps with a scheduled run) must not double-charge, double-email or double-tag. This is the same requirement `billing.md` makes of the Stripe webhook and `subscriptions-and-tagging.md` makes of tag-sync — apply the identical pattern: every job's write is an idempotent upsert keyed on something stable (a subscription id plus a billing period, an event id), never an unconditional insert.

## Layout

```
src/server/jobs/
  expire-subscriptions.ts     plain async function, no request context
  retry-failed-payments.ts    same shape
  index.ts                    JOBS registry the route handler dispatches through
src/app/api/cron/[job]/route.ts   thin, authenticated HTTP entry point
```

Each job in `src/server/jobs/` is a function that takes no `Request` and returns a plain result — this is what makes it unit-testable without an HTTP layer or a scheduler, and it is the thing any queue function (Inngest/Trigger.dev) would wrap unchanged if triggered async work is added later. Do not write job logic inline inside the route handler; the route is a dispatcher, not the implementation.

## Observability

Every job run logs its start, end, outcome and duration — tie this to `observability.md`'s structured-logging convention, not a bespoke format. A scheduled job that silently stops firing (a cron misconfigured on redeploy, a secret that rotated without updating the host) is worse than no job at all, because nobody notices until a customer does — the same point `subscriptions-and-tagging.md` makes about its rules engine applies here. At minimum, alert on three consecutive failed or missed runs, not on the first one (scheduler jitter and transient failures are normal; a trend is not).

## Local development

Trigger a job locally without waiting for a real schedule:

```bash
curl -X POST http://localhost:3000/api/cron/expire-subscriptions \
  -H "Authorization: Bearer $CRON_SECRET"
```

Wrap this as a `pnpm` script (`job:run -- expire-subscriptions`) rather than asking a developer to remember the header. If Inngest or Trigger.dev is adopted for the async-work side, use its own local dev CLI instead — both ship one specifically so a function can be invoked and its run inspected without deploying.

## Testing

| Test | Level | Covers |
| --- | --- | --- |
| Each job function against a fake repository/service layer, no HTTP, no scheduler | Unit | The same pattern as `billing.md`'s webhook tests against a fake `BillingProvider` — business logic in isolation. |
| Cron route rejects a missing or wrong `Authorization` header with 401 | Integration | The auth gate itself, independent of any job's logic. |
| Running a job twice in immediate succession produces the same end state as running it once | Integration | Idempotency under a retried or duplicated trigger. |
| A job that errors partway through leaves no partial, inconsistent writes | Integration | Wrap multi-step writes in a transaction; test the rollback path explicitly. |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Cron fires on the host's dashboard but the route 401s | `CRON_SECRET` not set on the deploy target, or set to a different value than the scheduler sends | Confirm the secret exists in every deployed environment, per the skill's standing environment-variable rule. |
| Subscriptions get expired/renewed twice in one day | Job not idempotent; overlapping runs (slow run plus a new scheduled trigger) | Key every write on something stable; make the job safe to run concurrently with itself. |
| A job times out partway through | Serverless function execution limit (Vercel's default is low minutes, not hours) exceeded by a large sweep | Page through the work instead of processing everything in one invocation, or move genuinely long-running work to a real queue/worker rather than a route handler. |
| Local testing works, production job never runs | Scheduler configured in `vercel.json`/the workflow file but never deployed, or pointed at the wrong route | Diff the configured schedule against what actually exists in the deployed route tree. |

## Related references

- `billing.md` — the webhook idempotency pattern this document applies to scheduled jobs.
- `subscriptions-and-tagging.md` — the lifecycle sweeps (expiry, trial expiry, grace period, renewal, payment retry) this infrastructure runs.
- `invoicing.md` — invoice generation and PDF retry paths that are triggered-async work, not scheduled sweeps.
- `email.md` — sending itself is triggered async work; this document's queue recommendation is what a retryable send runs on.
- `deployment.md` — where the cron trigger (Vercel Cron vs. a scheduled workflow) differs per deploy target.
- `observability.md` — the logging convention job runs follow.
