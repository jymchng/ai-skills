# Subscriptions, Tagging and Entitlements

A configurable subscription system — levels, billing durations, tags and entitlements managed as data, never as enums or hardcoded tiers — for applications whose task requires subscription functionality.

This is architectural guidance, not a second copy of the bundled template. `billing.md` documents the template's own worked example: two Stripe-priced plans (`pro`, `enterprise`) hardcoded in `plans.ts`. That example is intentionally minimal — a starting point for a task that needs *a* subscription, not *configurable* subscriptions. Build to this document instead of `plans.ts`'s enum the moment the task requires an administrator to add, rename, reprice or retire a level without a code change. Retrofitting later means migrating real subscriber data off an enum; it is cheaper to recognise the requirement up front.

## When this document applies

Use it when the task asks for any of: configurable pricing tiers, an admin-manageable plan catalogue, non-monthly/annual billing (lifetime, custom durations), tags driving access or segmentation, or entitlements that vary per plan. Skip it for a single fixed-price product with no tiers — `billing.md`'s plan catalogue is enough there.

## Core principle: configuration over code

Every concept below is a **row**, not a **branch**. A new subscription level, billing duration, tag or entitlement is a write to a table through an admin screen, never a deploy. The test for whether this principle is holding: *"Can an administrator add a 'Founders' tier with a 3-year billing duration without a pull request?"* If the answer involves touching a TypeScript union type, the design has regressed into an enum.

This cuts the other way too: do not build configuration surfaces nothing asks for. A task that only ever needs "free" and "paid" does not need a rules engine — it needs two rows and the exit criteria below.

## Data model

| Table | Purpose | Key columns |
| --- | --- | --- |
| `subscription_levels` | The tier catalogue | `id` (stable, never reused), `key` (slug, immutable), `name` (editable display label), `description`, `is_active`, `is_public`, `visibility` (`public` \| `private` \| `invite_only`), `self_service` (bool), `sort_order`, `metadata` (jsonb) |
| `subscription_durations` | Billing interval catalogue | `id`, `key`, `name`, `unit` (`day` \| `week` \| `month` \| `year` \| `lifetime` \| `custom`), `unit_count` (int, null for `lifetime`), `is_active`, `metadata` |
| `subscription_prices` | Price per (level, duration) | `id`, `subscription_level_id`, `subscription_duration_id`, `currency`, `amount_minor_units`, `is_active`, `valid_from`, `valid_to` |
| `entitlements` | The catalogue of grantable capabilities | `id`, `key` (stable), `name`, `type` (`boolean` \| `numeric_limit` \| `quota`), `unit` (for numeric types), `metadata` |
| `subscription_level_entitlements` | What a level grants | `subscription_level_id`, `entitlement_id`, `value` (boolean, number, or `unlimited` sentinel) |
| `tag_categories` | Namespaces | `id`, `key` (e.g. `subscription`, `billing`, `marketing`), `name` |
| `tags` | The tag catalogue | `id`, `tag_category_id`, `key` (unique within category), `name`, `slug`, `description`, `color`, `icon`, `is_active`, `managed_by` (`system` \| `manual`), `metadata` |
| `user_tags` | Assignment | `user_id`, `tag_id`, `assigned_at`, `assigned_by` (`system` \| user id), `source_event_id` (nullable FK to `subscription_events`) |
| `subscriptions` | The commercial relationship | `id`, `organisation_id` (or `user_id` for B2C), `subscription_level_id`, `subscription_duration_id`, `status`, `payment_status`, `access_status`, `started_at`, `current_period_start`, `current_period_end`, `trial_ends_at`, `cancel_at_period_end`, `cancelled_at`, `payment_provider`, `payment_provider_customer_id`, `payment_provider_subscription_id`, `metadata` |
| `subscription_history` | Immutable change log | `id`, `subscription_id`, `previous_level_id`, `new_level_id`, `previous_duration_id`, `new_duration_id`, `previous_status`, `new_status`, `effective_at`, `actor` (`system` \| user id), `reason`, `metadata` |
| `subscription_events` | Domain events, for tag/entitlement sync and consumers | `id`, `subscription_id`, `type`, `payload` (jsonb), `occurred_at`, `processed_at` |
| `subscription_rules` | Configurable automation | `id`, `name`, `trigger_event`, `conditions` (jsonb), `actions` (jsonb), `priority`, `is_active` |
| `subscription_rule_executions` | Audit + retry log | `id`, `subscription_rule_id`, `subscription_event_id`, `status` (`success` \| `failed` \| `retrying`), `error`, `executed_at` |

Conventions, consistent with `database.md`:

- `subscription_levels.id` and `.key` are both stable; `id` is the foreign key everywhere, `key` is for config/seed files and URLs. Renaming `.name` (the display label) must never touch `.key` or `.id` — that is precisely what makes a rename safe.
- No `pgEnum` for level, duration unit beyond the six listed, or tag key. An enum is appropriate for `subscriptions.status` (a small, closed, code-branched set — see below) and `tags.managed_by` (exactly two values, never extended); it is wrong for anything an admin screen is meant to create rows for.
- `subscription_prices` is separate from `subscription_levels` so a price change creates a new row (`valid_from`/`valid_to`) instead of mutating history. Join `subscriptions` to the price row that was active when the subscription started, not to today's price.
- Soft-delete `subscription_levels` and `subscription_durations` (`deactivated_at`, not a hard delete) when subscribers reference them — see "Deleting levels and durations" below.
- Unique constraint on `(user_id, tag_id)` in `user_tags`: a tag is present or absent, never duplicated. Assignment and removal are both idempotent upserts/deletes.

## Subscription levels

CRUD is a plain admin resource: create, list, update, deactivate (never hard-delete once a subscription references the row — see below), reorder (`sort_order`), and toggle `is_public` / `self_service` / `visibility`.

**Stable identifier vs. display name.** `id` (or `key`) is what every foreign key, tag mapping and historical record points to. `name` is cosmetic. Renaming "Professional" to "Growth" is an `UPDATE subscription_levels SET name = ...` that changes zero other rows — existing subscriptions, tags and invoices keep referencing the same `id` and keep reading the new name through the join. If a design makes a rename require a data migration, the level identity and its label have been conflated.

**Deleting levels and durations.** Never hard-delete a level or duration that any `subscriptions` row (current or historical) references — `subscription_history` must remain joinable. Deactivate instead (`is_active = false`, hidden from the catalogue and from self-service, existing subscribers unaffected) and only hard-delete rows that were never subscribed to (e.g. a level created by mistake and removed the same day).

**Feature bundles / inheritance.** Where levels share most of their entitlements, model the shared part as its own row in `subscription_level_entitlements` keyed by a reusable bundle id, rather than copying values onto every level — but do not build a generic inheritance graph until two real levels actually need to share a bundle.

## Billing durations

Represent `lifetime` as an explicit unit, not as a far-future `current_period_end`. A query for "subscriptions expiring soon" must not accidentally match a lifetime row because someone picked the year 9999 as a convention; `unit = 'lifetime'` makes every expiry query correct by construction and makes the renewal job's `WHERE unit != 'lifetime'` filter obvious.

For `custom`, store `unit` (`day` \| `month` \| `year`) and `unit_count` together (`{ unit: "month", unit_count: 18 }` for 18 months), and compute period end with calendar-aware date arithmetic (`date-fns`'s `addMonths`/`addDays`/`addYears`, or equivalent) — never `currentPeriodStart + unit_count * 30 * 86400_000`. A fixed 30-day month drifts the renewal date across months of different lengths and breaks on the 29th/30th/31st of a month; a fixed 365-day year misses every leap year. Test against a January 31st start renewing monthly (lands on the last day of February, not March 3rd) and a February 29th start renewing annually.

Price each `(level, duration)` pair independently in `subscription_prices` — "Professional Monthly" and "Professional Annual" are different rows, not a monthly price multiplied by twelve with a discount applied client-side. Trial periods, intro pricing and whether auto-renewal applies are duration-level configuration (a `lifetime` duration cannot auto-renew; a `custom` 15-day duration might represent a non-renewing promotional grant).

## Status model: four independent axes

A subscription's situation is not one status — collapsing it into one quickly produces impossible states ("expired but still being charged", "past due but access already revoked incorrectly"). Track four:

| Axis | Values | Who sets it |
| --- | --- | --- |
| **Lifecycle status** | `pending`, `trial`, `active`, `grace_period`, `past_due`, `suspended`, `cancelled`, `expired` | The subscription state machine, driven by lifecycle events and the renewal job |
| **Payment status** | `unpaid`, `paid`, `failed`, `refunded` | The payment provider webhook / reconciliation job |
| **Billing status** | `current`, `overdue` | Derived from payment status + due date, read by dunning |
| **Access status** | `entitled`, `restricted`, `revoked` | Derived from lifecycle status via a small, explicit mapping table — never computed ad hoc at each call site |

This is the generalisation of the Stripe-specific table in `billing.md`: that document's `subscription_status` enum is the lifecycle-status axis for the processor-driven case. Keep `lifecycle status` as a `pgEnum` (it is small, closed and every value is branched on in code); keep the other three as derived or provider-specific, not as a second parallel enum on the same table.

A concrete case this model exists for: a card fails on day one of a billing period. Payment status becomes `failed`, but lifecycle status stays `grace_period` (configurable length) so the customer keeps access while they update their card — access status stays `entitled` throughout the grace period and only flips to `restricted` once the grace period elapses with no successful payment. A system that conflates "payment failed" with "access revoked" locks out a customer over a bounced card on day one, which is the single most common support complaint a cleaner model avoids.

## Subscription history

`subscription_history` is append-only. Every level change, duration change, status transition and admin override inserts a row; nothing already written is updated. This is what makes "what did this customer have in March" an answerable query and what a support agent or a dispute reads before taking a customer's word for what they were promised. Record the actor (`system` for automated transitions, a user id for admin or self-service changes) and a human-readable reason for anything admin-initiated.

## Tags

### Tag as a first-class entity

A tag is a row in `tags`, scoped to a `tag_categories` row (its namespace). The pair `(category.key, tag.key)` is the stable identity — `subscription:professional` and `marketing:professional` are different tags that happen to share a key, and the category is what prevents the collision. Application code never special-cases a tag by string-matching its name; it looks up tags by `(category, key)` and checks `user_tags` by tag id.

### System-managed vs. manual

`tags.managed_by` is `system` or `manual`. System-managed tags (subscription level, subscription status, trial status, billing duration) are written only by the tag-sync consumer described below, in response to subscription events — never by a generic "edit this user's tags" admin form. Manual tags (VIP, beta tester, early adopter) are assigned and removed by an authorised admin directly. Enforce the boundary in the authorisation layer, not by convention: the bulk tag-editing endpoint must reject attempts to write a `managed_by = 'system'` tag unless the caller holds a specific override permission, and every override is audited the same way any other privileged operation is (see `security.md`).

### Automatic assignment: event-driven, not polled

Tag assignment is a consumer of `subscription_events`, not a cron job that recomputes every user's tags from scratch. A subscription state transition emits an event (see the event list below); a tag-sync handler reads the event and applies the tag delta (assign these, remove those) for that one user. This keeps the operation cheap, keeps the causal link to `source_event_id` on `user_tags` (so "why does this user have this tag" has an answer), and composes with the rules engine below.

The handler must be idempotent: processing the same event twice (a redelivered webhook, a retried job) must leave `user_tags` in the same state as processing it once. Model tag assignment as a set operation (`INSERT ... ON CONFLICT DO NOTHING` for the assign side, a plain delete keyed by tag id for the remove side), not as an append-only log of "tag added" actions — an idempotent set converges regardless of delivery order or count; a naive append log does not.

### The rules engine

A small, data-driven rules table (`subscription_rules`), not a general workflow engine. Each row is `trigger_event → conditions → actions`, evaluated in `priority` order when a matching event arrives:

```
trigger_event: "subscription.payment_failed"
conditions:    { "retry_count": { "gte": 3 } }
actions:       [
  { "type": "assign_tag", "tag": "customer:at_risk" },
  { "type": "notify", "template": "payment_failed_final_notice" }
]
```

Conditions are evaluated against the event payload plus the current subscription row; actions are a small fixed vocabulary (`assign_tag`, `remove_tag`, `set_status`, `grant_entitlement_override`, `revoke_entitlement_override`, `notify`, `emit_event`) rather than arbitrary code, which is what keeps this a rules engine instead of a second programming language. Every execution writes a `subscription_rule_executions` row (even on no-op or failure) so a support engineer can answer "why did this user's tags change at 3am" by reading one table. Failed executions retry with backoff and are surfaced, not silently dropped — a rule that silently stops firing is worse than no rule, because nobody notices the tags have drifted.

Resist building a generic condition DSL, a visual rule builder or branching/looping actions until a real rule needs them. The worked examples in this document (trial expiry, lifetime customer, high-value customer, upgrade) all fit the condition/action shape above.

## Entitlements: separate from tags, separate from authorisation

Three different questions, three different mechanisms — do not let any one of them answer another:

| Question | Answered by | Example |
| --- | --- | --- |
| "What segment is this user in?" | Tags | `subscription:professional`, `customer:high_value` |
| "What may this user's plan do?" | Entitlements | `api_access: true`, `max_projects: 20`, `api_requests_per_month: 10000` |
| "What may *this specific user* do, right now, on this resource?" | Authorisation (`authorisation.ts` / `permissions.ts`, extended — see below) | "Can user U delete project P in organisation O?" |

An entitlement check (`hasEntitlement(subscription, "api_access")`, `remainingQuota(subscription, "api_requests_per_month")`) always runs server-side, at the point of use, against the subscription's current level — never by checking `userHasTag("subscription:professional")` as a proxy for "may call the API." Tags can lag or be reassigned by a rule with a bug; entitlements are the authoritative, directly-joined answer. Extend the existing `ORG_ACCESS_STATEMENTS` / permission-check pattern from `auth.md` to also consult entitlements where a capability is plan-gated (e.g. a `project:create` permission check that also confirms the organisation's `max_projects` entitlement has headroom) rather than inventing a parallel authorisation system.

Entitlement types:

- **Boolean** — a feature is on or off (`priority_support`).
- **Numeric limit** — a hard ceiling (`max_projects: 20`, or the sentinel `unlimited`).
- **Quota** — a consumable allowance that resets on a period (`api_requests_per_month`); track usage separately (a counter table or a time-bucketed aggregate), not by counting rows in an unrelated table at request time.

## Payment provider abstraction

Generalise the `BillingProvider` interface in `billing.md` rather than replacing it: the interface (create customer, create checkout session, create portal session, verify + parse a webhook into a normalised event) is already provider-agnostic by design. What changes for a configurable catalogue is that `createCheckoutSession` takes a `(subscriptionLevelId, subscriptionDurationId)` pair resolved to a `subscription_prices` row, instead of a hardcoded `PlanId`. A subscription need not have an external payment provider at all — model an admin-granted complimentary subscription as `payment_provider: null`, `payment_status: "paid"` (or a dedicated `comp` status), never as a subscription with a fabricated Stripe id.

Webhook idempotency and signature verification follow `billing.md` exactly; nothing about a configurable catalogue changes the webhook security model.

## APIs

Resource-oriented, matching the application's existing route conventions (adjust the exact paths to house style):

```
/api/subscription-levels              GET, POST
/api/subscription-levels/:id          GET, PATCH, DELETE
/api/subscription-durations           GET, POST
/api/subscription-durations/:id       GET, PATCH, DELETE
/api/subscriptions                    GET, POST
/api/subscriptions/:id                GET, PATCH
/api/subscriptions/:id/cancel         POST
/api/subscriptions/:id/renew          POST
/api/subscriptions/:id/upgrade        POST
/api/subscriptions/:id/downgrade      POST
/api/subscriptions/:id/history        GET
/api/tags                             GET, POST
/api/tags/:id                         GET, PATCH, DELETE
/api/users/:id/tags                   GET, POST (assign), DELETE (bulk remove)
/api/users/:id/tags/:tagId            DELETE
/api/entitlements                     GET, POST
/api/users/:id/entitlements           GET
```

Keep business logic out of the route handlers (`architecture.md`'s layering applies unchanged): a route calls a service function in `src/server/subscriptions/` or `src/server/tags/`, which is what the rules engine, the renewal job and any future admin tool also call. A route handler that contains a `switch` on subscription status is a sign the state machine has leaked out of its module.

## Admin interface

Minimum surface: subscription levels (CRUD, reorder, activate/deactivate), billing durations (CRUD), prices per level/duration, a subscriptions list (filterable by status, level, payment status), a per-customer view (current subscription, full history, assigned tags, entitlements, payment history) with manual override actions (change level, extend period, grant lifetime, assign/remove manual tags, record a manual payment), tag management (CRUD, categories, usage counts), and the rule execution log. Every manual override is an audited action (`security.md`), both because it changes money and access, and because the audit trail is what `subscription_history` depends on to stay honest.

## Frontend: rendered from configuration

The pricing page, the plan comparison table and the billing-duration selector all read from `GET /api/subscription-levels` (filtered to `is_public` and, for the selector, filtered further to what that level's `self_service` flag allows) and `GET /api/subscription-durations`. Adding a level in the admin screen must make it appear on the pricing page with no frontend deploy. This rules out a React component with a hardcoded `['free', 'pro', 'enterprise']` array or a switch statement rendering a different card per plan id — the component maps over whatever the API returns and renders each level identically, varying only by its data (name, description, price, feature list from the joined entitlements).

## Security

- Authorisation for subscription mutation follows `auth.md`'s pattern exactly: `requireRole("admin")` for anything that changes another user's subscription, and the resolved organisation/user must match the authorised session — a user must never be able to PATCH their own `subscriptions` row directly to grant themselves a higher level or a tag.
- Treat subscription level, tags and entitlements the same way sessions are treated in `auth.md`: read from the database on every check, never trust a client-supplied level id or tag list.
- Webhook idempotency and signature verification are non-negotiable (`billing.md`), because a replayed or forged event is a direct path to a free upgrade.
- Rate-limit the admin tag-bulk-assign and subscription-override endpoints the same as any privileged, high-blast-radius action.
- Validate every subscription-level and entitlement configuration on write (price ≥ 0, `unit_count` > 0 for non-lifetime durations, entitlement `value` matches its declared `type`) — a malformed admin-entered config must fail the write, not silently misbehave for every subscriber on that level.

## Background processing

Use the project's existing job/scheduling mechanism (do not introduce a second one for this feature):

- **Expiry sweep** — find subscriptions whose `current_period_end` has passed with no renewal recorded; transition lifecycle status, emit `subscription.expired`.
- **Trial expiry** — same shape for `trial_ends_at`.
- **Grace-period sweep** — transition `grace_period → suspended` once the configured grace window elapses with payment still `failed`.
- **Renewal** — for auto-renewing durations, charge and extend the period; for `lifetime` and non-renewing `custom` durations, this job must explicitly skip the row (filter on `unit`), not merely fail to match a monthly cron pattern.
- **Payment retry** — scheduled retries for `failed` payments, per the provider's or the application's own dunning schedule.
- **Rule-execution retry** — retry `subscription_rule_executions` rows left in `retrying`.

Every job is idempotent (safe to run twice for the same subscription on the same day) and observable (logs what it changed and why, per `observability.md`).

## Testing

| Test | Level | Covers |
| --- | --- | --- |
| Level/duration/tag/entitlement CRUD, including deactivate-not-delete | Unit | `src/server/subscriptions/*`, `src/server/tags/*` |
| Custom-duration date arithmetic: month-end start dates, leap-year Feb 29 annual renewal, DST transition | Unit | The date-arithmetic helper in isolation — this is the single most bug-prone piece of the whole system |
| Tag assignment/removal idempotency: process the same event twice | Unit | The tag-sync consumer |
| Rule evaluation: condition matching, action application, priority ordering | Unit | The rules engine |
| Entitlement evaluation, including `unlimited` and quota remaining | Unit | `hasEntitlement` / `remainingQuota` |
| Registration → default tags; upgrade → tag replacement + history row; trial → expiry → tag/status change; lifetime purchase → lifetime tag + no renewal job match | Integration (real DB) | End-to-end through the service layer |
| Duplicate webhook/event delivery produces no duplicate tag, history or rule-execution rows | Integration | Idempotency under retry |
| Deleting a level with active subscribers is rejected or deactivates instead | Integration | The delete-vs-deactivate guard |
| Renaming a level does not change `subscription_history` or `user_tags` foreign keys | Integration | Stable-id vs. display-name separation |

Coverage expectations follow `testing.md`; this module's date-arithmetic and idempotency paths are exactly the branches worth a unit test each, not a single happy-path test.

## Domain events

Emitted to `subscription_events` and consumable by the tag-sync handler, the rules engine, notifications, analytics and anything else that needs to react without being wired directly into the subscription service:

`subscription.created`, `subscription.activated`, `subscription.trial_started`, `subscription.trial_ended`, `subscription.renewed`, `subscription.upgraded`, `subscription.downgraded`, `subscription.cancelled`, `subscription.expired`, `subscription.suspended`, `subscription.resumed`, `subscription.payment_failed`, `subscription.payment_succeeded`.

Each consumer owns its own processing cursor/offset and failure handling; the subscription service that emits the event does not know or care who consumes it. Adding a new consumer (e.g. a future analytics export) must never require changing the code that emits the event.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| A level rename changed old invoices/history | Display name and stable id were conflated | Separate `key`/`id` from `name`; history and invoices must join on the stable id. |
| Same event processed twice created two tag rows | Tag assignment modelled as append-only instead of a set | Make assignment an idempotent upsert keyed on `(user_id, tag_id)`. |
| Renewal job tried to renew a lifetime subscription | Expiry computed from a far-future date instead of an explicit `lifetime` unit | Add the explicit unit and filter renewal jobs on it. |
| Monthly renewal date drifts across months | Fixed 30-day arithmetic | Use calendar-aware date math (`addMonths`, not `+ 30 * 86400_000`). |
| User lost access the instant a card failed | Access status derived directly from payment status | Introduce the grace-period lifecycle state; derive access status from lifecycle status, not payment status directly. |
| Admin tag edit silently overwrote a system tag | No `managed_by` boundary enforced | Reject manual writes to `managed_by = 'system'` tags without an explicit override permission. |
| Pricing page didn't show a newly created level | Frontend hardcoded the level list | Render from `GET /api/subscription-levels`; never hardcode levels in a component. |

## Related references

- `billing.md` — the bundled template's concrete, minimal (two-plan) Stripe example; this document generalises it.
- `invoicing.md` — invoice and credit-note generation against subscriptions and payments.
- `auth.md` — the permission/role pattern this document extends with entitlements.
- `database.md` — schema and migration conventions applied to the tables above.
- `security.md` — authorisation, webhook verification and audit-logging requirements.
- `testing.md` — coverage thresholds and fixture conventions this document's tests follow.
- `background-jobs.md` — the expiry sweep, trial-expiry, grace-period and renewal jobs this document's "Background processing" section assumes exist; the mechanism itself lives there.
- `email.md` — the transport behind every notification in the "Domain events" list.
- `rate-limiting.md` — the admin bulk-tag and subscription-override limits this document's "Security" section calls for.
- `audit-logging.md` — where every manual override and system-managed-tag exception actually gets recorded.
