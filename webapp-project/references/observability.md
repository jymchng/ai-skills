# Observability

Errors, traces and structured logs that are opt-in by construction: a clone with no DSN reports nowhere and still boots.

## Stack

| Signal | Tool | Configured in | Enabled when |
| --- | --- | --- | --- |
| Server exceptions | `@sentry/nextjs` | `sentry.server.config.ts` via `src/instrumentation.ts` | `SENTRY_DSN` is set |
| Edge exceptions | `@sentry/nextjs` | `sentry.edge.config.ts` via `src/instrumentation.ts` | `SENTRY_DSN` is set |
| React errors / router | `@sentry/nextjs` | `src/instrumentation-client.ts` | `NEXT_PUBLIC_SENTRY_DSN` is set |
| Request errors | `captureRequestError` hook | `src/instrumentation.ts` | `SENTRY_DSN` is set |
| Traces | Sentry performance | both configs | DSN set; 10% sample by default |
| Logs | stdout JSON | throughout | always |

## Why opt-in

Every Sentry entry point checks for a DSN first:

```ts
export async function register(): Promise<void> {
  if (!process.env.SENTRY_DSN) return;
  if (process.env.NEXT_RUNTIME === "nodejs") await import("../sentry.server.config");
  if (process.env.NEXT_RUNTIME === "edge") await import("../sentry.edge.config");
}
```

Three consequences worth keeping:

1. **A fork boots anywhere.** No account, no vendor lock, no build-time secret.
2. **Nothing leaves a developer machine** unless they ask for it.
3. **The dynamic `import()` is what keeps the Node SDK out of the edge bundle** — a top-level `import "@sentry/nextjs"` in `instrumentation.ts` would ship Node-only code to the edge runtime and fail at build.

`instrumentation-client.ts` follows the same rule against `NEXT_PUBLIC_SENTRY_DSN`. A DSN is an ingest identifier, not a credential — it is safe in a bundle, and that is why it is the one Sentry value allowed a `NEXT_PUBLIC_` prefix.

## Sample rates

| Setting | Default | Why |
| --- | --- | --- |
| `tracesSampleRate` | `0.1` | A SaaS app at 100% produces unreadable, expensive traces. |
| `replaysSessionSampleRate` | `0` | Session replay captures DOM text — off by default for PII reasons. |
| `replaysOnErrorSampleRate` | `0.1` | Replay only around a failure, where it is worth the PII review. |

Override with `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE`. Raise it for a short investigation; do not leave it at 1.0.

## Scrubbing

`sentry.server.config.ts` strips credential-bearing fields before an event leaves the process:

```ts
beforeSend(event) {
  if (event.request?.cookies) delete event.request.cookies;
  if (event.request?.data) delete event.request.data;
  return event;
}
```

Cookies carry session tokens; request bodies carry passwords on `/sign-in` and card-adjacent data elsewhere. Headers are the next thing to scrub if you add auth headers to the request object. Add fields here rather than relying on reviewers to avoid logging them.

## Structured logs

Log one JSON object per line, and keep the shape stable so a query is possible:

```ts
console.info(
  JSON.stringify({ level: "info", route, requestId, organisationId, outcome, durationMs }),
);
```

| Include | Never include |
| --- | --- |
| `route`, `requestId`, `organisationId` | Cookies, `Authorization` headers |
| `outcome` (`ok`, `denied`, `error`), `durationMs` | Request bodies, form values |
| Error `name` and a non-identifying message | Email addresses, tokens, Stripe secrets |

`organisationId` is the single most useful field in a multi-tenant app: it turns "someone got a 403" into "which tenant, and is it cross-tenant access". It is an opaque UUID, not PII.

## What to alert on

| Signal | Threshold | Why it matters |
| --- | --- | --- |
| New Sentry issue | Any | Unseen bugs are the expensive ones. |
| Error rate | > 1% of requests over 5 min | Distinguishes a bug from an outage. |
| Webhook non-2xx | Any sustained | Subscription state silently stops updating; Stripe retries then gives up. |
| Auth callback/state errors | Spike | Usually a redirect-URI or cookie-domain misconfiguration after a deploy. |
| `past_due` subscriptions | Rising | Payment failures surface as churn a month later. |
| p95 latency on tenant list pages | Regression | Missing index, or an N+1 introduced by a new relation. |
| Health endpoint | Two consecutive failures | Deploy went wrong; roll back. |

Alert on symptoms users feel. Alerting on CPU or per-route error counts without a user-visible symptom trains people to ignore the pager.

## Health endpoint

A `/api/health` route that answers `200` with a shallow check (process up, env valid) is enough for a platform health check. Do not make it query Postgres on every poll: a database blip then restarts healthy instances and turns a slowdown into an outage. Keep a separate deeper readiness check if the platform supports one.

## Local development

- Leave `SENTRY_DSN` unset: no network calls, no noise, no account.
- To test the wiring once, set a DSN from a throwaway Sentry project and trigger an error from a server component.
- `pnpm build` with `SENTRY_AUTH_TOKEN` set uploads source maps. Without it, stack traces are minified — acceptable locally, not in production.

## Alternatives and trade-offs

| Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| Sentry (this template) | Errors + traces + replay in one SDK, first-class Next.js integration, source maps | Per-event pricing at volume, a third-party script in the browser | You want one vendor and minimal setup. |
| OpenTelemetry + Grafana/Datadog | Vendor-neutral, real trace propagation across services, existing dashboards | You own the collector and the pipeline; errors need a separate story | You already run infrastructure monitoring, or are multi-service. |
| Axiom / Baselime / Better Stack | Cheap high-volume logs, fast queries, simple ingest | Not an error tracker; you build the alerting | Logs are the primary signal and the budget is tight. |
| Vercel Analytics + Speed Insights | Zero setup on Vercel, real user metrics | Vercel-only, no exception detail | You deploy on Vercel and only need web vitals. |
| PostHog | Product analytics + session replay + flags in one | Sampling and PII configuration is on you | You need product analytics as well as errors. |
| Logs only (`console` + platform log drain) | No dependency, no cost, no PII risk | No grouping, no traces, slow to diagnose | Very early stage, or strict data-residency rules. |

The template picks Sentry because error grouping plus a trace per failing request is the highest information per setup minute, and because the opt-in gate means trying the alternatives later costs nothing: nothing is instrumented until a DSN appears.

Two rules survive any vendor swap:

- **Instrument at the boundary, not everywhere.** One capture in the route handler or error boundary beats a `captureException` in every function.
- **Never let observability break a request.** A failing transport must not turn a 200 into a 500 — wrap the sender, or use the SDK's own async transport (as Sentry's is).

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| No events in Sentry | `SENTRY_DSN` unset, or set only in `.env.local` for the build | Set it in the deployed environment and rebuild. |
| Build fails on edge with Node-only Sentry error | Static top-level SDK import in `instrumentation.ts` | Keep the dynamic `import()` inside the runtime branch. |
| Browser events missing | `NEXT_PUBLIC_SENTRY_DSN` unset (it is inlined at build time) | Set it before `pnpm build`; restart dev server after changing it. |
| Minified stack traces | No `SENTRY_AUTH_TOKEN` / org / project at build | Add them to the build environment. |
| PII showing up in issues | Body/cookie scrubbing removed or bypassed | Restore `beforeSend`; audit new `captureException` call sites. |
| Duplicate events per request | Captured in both the boundary and a nested helper | Capture once, at the outermost boundary. |
| Traces but no errors | `tracesSampleRate` set, `beforeSend` throwing | A throw in `beforeSend` drops the event — keep it total. |

## Related references

- `security.md` — what must never appear in a log, metric label or error report.
- `deployment.md` — environment matrix, release/rollback sequence, platform log drains.
- `billing.md` — webhook failures as an alerting signal.
- `architecture.md` — error boundaries and the request lifecycle.
- `background-jobs.md` — the logging convention every scheduled/triggered job run follows.
- `audit-logging.md` — where a security-relevant audit entry (a cross-tenant access attempt, a role-escalation attempt) is alerted in addition to being stored.
