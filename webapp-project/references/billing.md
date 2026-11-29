# Billing

Stripe Checkout for subscriptions, a customer portal for self-service changes, and a webhook that is the only writer of subscription state.

## Stack

| Piece | Choice | Notes |
| --- | --- | --- |
| Processor | Stripe (`stripe` 19.x) | Hosted Checkout and Billing Portal; no card data touches this app. |
| Checkout | Stripe Checkout (subscription mode) | PCI scope stays at SAQ A. |
| Customer self-service | Stripe Billing Portal | Upgrades, invoices, payment methods, cancellation. |
| Source of truth | `subscriptions` table, written by webhooks | Checkout redirects are UX, not truth. |
| Signature verification | `stripe.webhooks.constructEvent` | Raw body, never re-serialised JSON. |
| Secrets | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ENTERPRISE` | All server-only; none under `NEXT_PUBLIC_`. |

## Layout

```
src/server/billing/
  plans.ts        plan catalogue, price<->plan mapping (no SDK, no env)
  provider.ts     BillingProvider interface + normalised event/status types
  stripe.ts       the only file that imports the Stripe SDK
  webhook.ts      event orchestration against a BillingRepository
  index.ts        composition root: repository, provider cache, server actions
src/app/api/stripe/webhook/route.ts   raw-body endpoint
src/server/actions/billing.ts         "use server" wrappers for the UI
src/components/billing/plan-actions.tsx  client islands (useActionState)
```

The layering is deliberate: `webhook.ts` imports neither Stripe nor the database, so organisation resolution and idempotency are unit-testable with a fake provider and a fake repository. Only `stripe.ts` knows Stripe exists.

## Data model

| Column | Type | Why |
| --- | --- | --- |
| `organisation_id` | `uuid`, FK, `on delete cascade` | A subscription belongs to a tenant, never a user. |
| `stripe_subscription_id` | `text`, unique | Idempotency key for upserts. |
| `stripe_price_id` | `text` | Maps back to a plan; never store the plan name only. |
| `status` | `subscription_status` enum | Exhaustive branching in handlers. |
| `current_period_start` / `end` | `timestamptz` | Drives "renews on" UI and dunning. |
| `cancel_at_period_end` | `boolean` | Distinguishes cancel-now from cancel-at-renewal. |
| `created_at` / `updated_at` | `timestamptz` | Audit trail kept after cancellation. |

The enum mirrors the processor's states (`trialing`, `active`, `past_due`, `canceled`, `incomplete`, `incomplete_expired`, `unpaid`, `paused`) rather than inventing a smaller set: mapping a processor state to a made-up one loses the information support needs.

## Plan catalogue

`plans.ts` is plain data — no SDK, no environment. Prices live there in minor units (pence) with an explicit currency, and the Stripe price IDs come from the caller, which keeps the mapping testable:

```ts
const prices = { pro: "price_123", enterprise: "price_456" };
priceIdForPlan("pro", prices);        // "price_123"
planForPriceId("price_456", prices);  // "enterprise"
```

`offeredPlans()` returns the catalogue annotated with which plans this deployment actually sells, so the pricing page can grey out a plan whose price ID is unset instead of failing at click time.

## Checkout flow

1. The user clicks "Upgrade to Pro" — a client island calling `startCheckoutAction` through `useActionState`.
2. `startCheckout` rejects an unknown or free plan, and rejects a deployment without `STRIPE_SECRET_KEY` plus at least one price ID (`isBillingConfigured()`), before any network call.
3. `resolveBillingOrganisation(orgSlug)` calls `requireRole("admin")`, then loads the organisation and **verifies the resolved row matches the authorised organisation**. Owners and admins only: comparing ids stops a member of one tenant acting on another's slug.
4. A Stripe customer is created lazily and persisted **before** the redirect, so an abandoned checkout still leaves the organisation mapped to a customer the portal can reuse.
5. `createCheckoutSession` is called with `success_url` / `cancel_url` built from `NEXT_PUBLIC_APP_URL`, and `metadata.organisationId`.
6. `redirect(url)` runs **outside** the `try`/`catch` in the action — Next throws `NEXT_REDIRECT`, and catching it would silently swallow the redirect.

## Webhook flow

The endpoint at `/api/stripe/webhook` is the only writer of subscription state.

| Step | Behaviour | Why |
| --- | --- | --- |
| Read body | `await request.text()` | Signatures cover the exact bytes; `request.json()` re-serialises and breaks them. |
| No `STRIPE_WEBHOOK_SECRET` | `503` | Unconfigured deployment must not trust an unsigned body. |
| Missing/empty signature | `400` | A forged or misrouted delivery; nothing is written. |
| Signature mismatch | `400` | Never retryable, so Stripe should not retry. |
| Unexpected failure | `500` (propagate) | Stripe **should** retry a transient failure. |
| Success | `200` | Stripe stops retrying. |

`runtime = "nodejs"` is required: the SDK's signature check and the Postgres driver need Node APIs.

Normalisation happens in `stripe.ts` (`mapStripeEvent`), giving `webhook.ts` one of three shapes: `subscription.upsert`, `subscription.deleted`, `checkout.completed`, or `unhandled`. Event types outside the subscription lifecycle are recorded as `ignored`, not errors — processors emit dozens per minute and none of them is a bug.

### Organisation resolution

Metadata is authoritative but not guaranteed (a subscription created in the Stripe dashboard has none), so resolution falls back in order:

1. `metadata.organisationId` → lookup by id;
2. the recorded `stripe_customer_id` on the organisation;
3. the existing subscription row with that `stripe_subscription_id`.

If all three miss, the event is `ignored` with a reason — a log line is better than writing a row to a guessed tenant.

### Idempotency

Every branch either upserts on `stripe_subscription_id` or writes the same value again, so a duplicate delivery is a no-op. Stripe retries for up to three days; the handler must be safe to run twice, not merely unlikely to run twice.

## Authorisation

Billing is where a tenant-isolation bug becomes a money bug:

- Every entry point (`startCheckout`, `openBillingPortal`) resolves the organisation through `requireRole("admin")`.
- The resolved org id must equal the session's org id, so a valid admin of tenant A cannot pass tenant B's slug.
- Route handlers and pages never call Stripe directly; they call these two functions.
- Raw processor errors are mapped to user-facing text (`toUserFacingBillingError`) so an internal Stripe message never reaches the browser.

## Reading subscription state

- Server components read the `subscriptions` row through the repository; the page does not call Stripe.
- Gating: treat `active` and `trialing` as entitled, `past_due` as entitled-but-warned, everything else as not entitled.
- Never gate on the presence of a `stripe_customer_id` — a customer exists after the first click, before any payment.

## Local development

```bash
pnpm dev
stripe listen --forward-to localhost:3000/api/stripe/webhook   # prints whsec_..., put it in STRIPE_WEBHOOK_SECRET
stripe trigger customer.subscription.updated
```

The Stripe CLI's `listen` secret is a different value from the dashboard endpoint's; a `400 Invalid signature` locally is almost always the wrong `whsec_`.

## Testing

- `webhook.ts` against a fake `BillingProvider` and an in-memory `BillingRepository`: duplicate delivery, unknown organisation, missing signature, cancellation, period rollover.
- Signature verification: a real payload and a real `constructEvent` with a test secret; assert a tampered body throws.
- The route: `503` without a secret, `400` for a bad signature, `200` on success.
- Checkout: assert `redirect()` is called with the URL the provider returned — the regression that made "Upgrade" a no-op.
- Do not mock the Stripe SDK in tests that exercise `parseEvent`; you would be testing the mock's signature check.

## Alternatives and trade-offs

| Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| Stripe (this template) | Best-documented API, hosted Checkout/Portal remove PCI scope, huge ecosystem, test clocks and CLI | 1.4–2.9% + fixed fee, per-feature pricing creeping up, US-centric tax story | You want the default path and the least custom code. |
| Paddle / Lemon Squeezy | Merchant of record: they handle global VAT/sales tax and remittances | Higher cut, less control over checkout UX, slower payout | You sell globally to consumers and do not want tax registration. |
| Chargebee / Recurly | Advanced dunning, entitlement rules, invoicing, revenue recognition | A second subscription system to keep in sync; usually an enterprise contract | Finance needs invoices, proration rules and revenue reporting. |
| Stripe Billing + custom portal | Full control of the customer experience | You rebuild invoices, payment-method updates, dunning; more PCI-adjacent surface | The portal's branding is a hard requirement. |
| No billing layer, feature flags only | Simplest possible | Manual contracts and invoicing; no self-service | B2B enterprise sales with annual invoices. |

The `BillingProvider` interface exists so the first three rows are a swap in `stripe.ts` plus one composition change, not a rewrite of the webhook logic. Because subscription state is processor-specific, the database keeps a `stripe_*` prefix rather than pretending to be neutral: a fake neutrality would leak anyway at reconciliation time.

Separate the two money questions: **entitlement** (what may this tenant do now — derive from the `status` enum, cache nothing) and **revenue** (what was invoiced — lives in the processor, query it there). Deriving entitlement from invoices is a classic source of users losing access during a payment-method update.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Webhook returns 400 | Wrong `STRIPE_WEBHOOK_SECRET`, or a proxy re-serialised the body | Use the CLI's `whsec_` locally; read `request.text()`, not `.json()`. |
| Webhook 503 in production | `STRIPE_WEBHOOK_SECRET` unset | Set it and redeploy. |
| Subscription row never appears | Router/body parser consumed the stream before the handler | Keep `runtime = "nodejs"` and read the raw text in the route itself. |
| "Upgrade" does nothing | Redirect executed inside the `try` block | `redirect(url)` after the `catch`, at function scope. |
| `Invalid signature` only in production | Endpoint secret differs per environment/endpoint | Copy the secret from the correct dashboard endpoint. |
| Entitlement flickers | Gating on `stripe_customer_id` | Gate on `status`. |
| Duplicate subscription rows | Missing unique index on `stripe_subscription_id` | Add the unique constraint; upsert on it. |
| Portal 500 "no customer" | Organisation never completed or started checkout | `openBillingPortal` must require `stripe_customer_id`; send them to checkout first. |

## Related references

- `security.md` — secret handling, webhook threat model.
- `database.md` — subscription table, enum conventions, migrations.
- `deployment.md` — environment matrix, webhook endpoint registration.
- `testing.md` — how the webhook and checkout tests are organised.
- `email.md` — dunning and payment-confirmation notifications; nothing in this document sends one today.
- `background-jobs.md` — payment-retry scheduling for a `past_due` subscription, run outside the webhook's own request/response cycle.
