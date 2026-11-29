# Rate Limiting

A shared-store limiter for everything outside auth — the template rate-limits sign-in and sign-up today; nothing else.

## What's already covered

`src/server/auth/index.ts` configures Better Auth's own limiter, scoped to its own endpoints:

```ts
rateLimit: {
  enabled: true,
  window: 60,
  max: 100,
  customRules: {
    "/sign-in/email": { window: 60, max: 5 },
    "/sign-up/email": { window: 60, max: 3 },
    "/sign-in/social": { window: 60, max: 20 },
    "/request-password-reset": { window: 300, max: 3 },
    "/send-verification-email": { window: 300, max: 3 },
  },
},
```

That covers credential stuffing and verification-email spam. It covers nothing else: the projects CRUD actions, the billing checkout/portal actions, and the organisations REST route all run with no limit. `security.md`'s checklist already says "rate limiting considered for auth, invite and write endpoints" — this document is what actually does the "write endpoints" half.

## No middleware, for the same reason auth has none

`auth.md` argues against a middleware-based route guard: "a matcher-based guard drifts from the route table and misses newly added segments, whereas a layout cannot protect a segment it does not wrap... a Server Action can be invoked directly without ever rendering the layout." The identical argument applies here. A middleware limiter keyed on URL patterns misses every new server action and route handler the moment it's added, and a Server Action bypasses middleware's route matching entirely in some configurations. Call a limiter explicitly at the top of each entry point that needs one — the same posture as every other cross-cutting check in this skill.

## A shared store is required

The app may run as multiple serverless instances with no shared memory, so an in-process counter limits nothing in production — it resets per cold start and never agrees across instances. Use `@upstash/ratelimit` with `@upstash/redis` as the default: serverless-friendly (HTTP-based, no persistent connection), a sliding-window algorithm out of the box, and it pairs with the Vercel-first deployment story in `deployment.md`. For the Docker/VPS path, the same library works against any Redis-compatible endpoint, including a self-hosted one — and if `background-jobs.md` lands on BullMQ for that same deploy target, the two share one Redis instance rather than provisioning two.

## The helper

```ts
// src/server/rate-limit.ts
import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

const redis = Redis.fromEnv();

const limiters = {
  mutation: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(20, "60 s") }),
  sensitive: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(5, "60 s") }),
} as const;

export async function rateLimit(
  identifier: string,
  bucket: keyof typeof limiters,
): Promise<{ success: boolean; retryAfter: number }> {
  const { success, reset } = await limiters[bucket].limit(identifier);
  return { success, retryAfter: Math.ceil((reset - Date.now()) / 1000) };
}
```

Called at the top of the handler, before any database write:

```ts
export async function createProject(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const session = await requireSession({ returnTo: "/dashboard" });
  const { success, retryAfter } = await rateLimit(session.user.id, "mutation");
  if (!success) {
    return { ok: false, error: `Too many requests. Try again in ${retryAfter}s.` };
  }
  // ... existing logic
}
```

A route handler returns an actual `429` with `Retry-After` instead; a Server Action returns the typed `ActionResult` failure shape it already uses everywhere else (`src/types/index.ts`) rather than throwing.

## Identifier strategy

| Caller | Key on | Why |
| --- | --- | --- |
| Anonymous request | IP address | The only signal available. Accept that it undercounts behind a shared corporate NAT and overcounts a single abusive actor behind rotating IPs — it's a floor, not a precise measurement. |
| Authenticated request | User id or organisation id | Precise once a session exists; prefer this over IP whenever one is available. |
| Endpoints worth defending from both a single bad actor *and* a single IP hitting many accounts | A combined `ip:route` key alongside the user-id key | Two limiters, both must pass — e.g. invite-sending, where one compromised account spraying invites and one IP spraying signups are different attacks. |

## Limits by endpoint class

| Class | Example | Posture |
| --- | --- | --- |
| Public, unauthenticated reads | Landing page data, public pricing | Generous — the goal is abuse prevention, not throttling normal traffic. |
| Authenticated mutations | Create/update a project | Moderate — `limiters.mutation` above. |
| Sign-up/invite-adjacent | Sending an organisation invite | Tight — `limiters.sensitive` above; spam here costs the recipient, not just the app. |
| **Webhook endpoints — do not rate-limit like the above** | `/api/stripe/webhook` | `billing.md`'s webhook handler is retried by Stripe on anything but a `2xx`. Rate-limiting it like a user endpoint turns a transient limit breach into a permanently dropped billing event, because the retry *also* gets limited. Exclude webhook routes from this mechanism entirely, or give them a ceiling far above any plausible legitimate delivery rate. |

## Testing

| Test | Level | Covers |
| --- | --- | --- |
| The limiting function against an in-memory fake store | Unit | Window/threshold logic, with no real Redis needed. |
| Two different identifiers never share a bucket | Unit | Key construction. |
| Hitting the real configured limit against a test Redis instance returns `success: false` on the request past the threshold | Integration | The actual Upstash integration, not just the logic around it. |
| A webhook route is unaffected by the generic limiter under burst traffic | Integration | The explicit webhook exclusion. |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| An entire office gets rate-limited together | IP-only keying behind a shared NAT | Key authenticated traffic on user/org id instead of IP wherever a session exists. |
| Limits never reset | Clock skew between app and Redis, or a TTL bug in a custom implementation | Use the library's built-in sliding-window primitive rather than hand-rolling TTL math. |
| Webhooks failing under load for no visible app-side reason | The webhook route was accidentally covered by the generic limiter | Confirm webhook routes call no rate-limit helper, or use a dedicated, very high ceiling. |
| Rate limiting works locally but not in production | Local dev fell back to an in-memory store; production Redis credentials misconfigured | Fail loudly (throw at boot) if Redis env vars are missing in a non-development environment, rather than silently degrading to unlimited. |

## Related references

- `auth.md` — the existing endpoint-specific limiter this document extends to everything else, and the no-middleware argument this document reuses.
- `security.md` — the checklist item this document implements.
- `billing.md` — why webhook routes are excluded.
- `background-jobs.md` — shares a Redis instance, if both are in use.
- `deployment.md` — which Redis topology fits the chosen deploy target.
