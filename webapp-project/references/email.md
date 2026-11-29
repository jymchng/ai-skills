# Transactional Email

The transport that doesn't exist yet — verification, password reset, invites, billing notices and invoice delivery all depend on it, and today none of them can actually send anything.

`src/server/auth/index.ts` sets `requireEmailVerification: false` with a comment admitting why: *"Verification mail is the email worker's responsibility; leaving this off keeps sign-up usable until that transport is wired up."* `.env.example` has zero email-provider variables. This document is that transport.

## The provider abstraction

Mirror `billing.md`'s `BillingProvider` pattern exactly — an interface the rest of the app calls, with exactly one file that imports the SDK:

```
src/server/email/
  provider.ts      EmailProvider interface + normalised send/result types
  resend.ts         the only file that imports the Resend SDK
  templates/        React Email components (.tsx), one per transactional message
```

```ts
// src/server/email/provider.ts
export interface SendEmailInput {
  readonly to: string;
  readonly template: EmailTemplate;
  readonly data: Record<string, unknown>;
}

export interface EmailProvider {
  send(input: SendEmailInput): Promise<{ id: string }>;
}
```

Every call site (`src/server/auth/index.ts`'s callbacks, an invite action, a billing webhook handler) depends on `EmailProvider`, never on `resend.ts` directly — the same reason `billing.md` keeps Stripe behind `BillingProvider`: swapping providers later touches one adapter, not every call site, and tests substitute a fake implementing the same interface instead of mocking an SDK.

## Provider choice

| Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| **Resend (default for this stack)** | React Email integration (render `.tsx` templates server-side with no separate templating language), good Next.js-adjacent DX, reasonable free tier, solid deliverability reputation | Younger than Postmark/SES; smaller track record at very high volume | The default — matches the rest of the stack's React-first conventions and needs the least glue code. |
| Postmark | Best-in-class transactional deliverability and inbox-placement reputation; dedicated IP pools available | No marketing-email tier (transactional-only by design, which is also why it's good at it); pricier per message than SES | Deliverability is the overriding concern — a password-reset email landing in spam is a support incident. |
| AWS SES | Cheapest at volume by a wide margin; scales to very high throughput | Worst DX of the group (manual template/sending setup, no built-in React integration); reputation and warmup are entirely the operator's problem | Volume is high enough that per-message cost dominates the decision, and someone is willing to own deliverability. |
| Mailgun / SendGrid | Established, broad feature sets, large existing user base | Deliverability reputation is mixed and shared across many tenants on the same sending infrastructure | An existing account/contract already exists; not a reason to start with either on a fresh project. |

## Wiring points in the existing template

- **Better Auth's email callbacks**, `src/server/auth/index.ts`: `emailAndPassword.sendResetPassword` and the verification-email hook. Both are currently absent, which is exactly why `requireEmailVerification` is `false`. Add them as thin calls into the `EmailProvider`, and only then flip `requireEmailVerification: true`.
- **Organisation invitations**: Better Auth's organisation plugin writes to the `invitations` table (`src/db/schema/organisations.ts`) when an owner invites someone — the plugin does not email them. Something has to call `EmailProvider.send` with the invite template and link when that row is created.
- **Billing and subscription notifications**: `subscriptions-and-tagging.md`'s domain-event list (`subscription.trial_ended`, `subscription.payment_failed`, …) and `invoicing.md`'s "Email and Notifications" section both assume a transport exists to attach these to. This document is that transport layer; neither of those documents re-describes it.
- **Invoice delivery**: `invoicing.md` requires invoice PDFs be attachable to outgoing mail — the `EmailProvider.send` interface above needs an `attachments` field for that case specifically (a generated PDF buffer, not a storage URL, since the attachment should travel with the message).

## Environment variables

Follow the skill's three-places rule (`.env.example`, the `server`/`client` schema in `src/lib/env.ts`, the `runtimeEnv` map):

| Variable | Purpose |
| --- | --- |
| `RESEND_API_KEY` | Server-only; never `NEXT_PUBLIC_`. |
| `EMAIL_FROM` | The verified sending address/domain. |
| `EMAIL_REPLY_TO` | Optional; where a recipient's reply actually goes, often different from the sending address. |

## Templates

Write templates as React Email components (`@react-email/components`), rendered server-side to HTML and a plain-text fallback — not hand-written HTML strings. Keep them text-first: a transactional email that fails to render HTML (a corporate mail gateway, an old client) still has to say "click here to reset your password" in plain text. Preview locally with the React Email dev server rather than sending real test emails to iterate on copy or layout.

## Security

- Never reveal whether an email address exists through send behaviour — `auth.md` already states this for password reset ("If that address is registered, a link is on the way"); the email layer must not leak the answer through a different response time or a different email for "exists" vs. "doesn't."
- Sending is itself a resource that needs its own budget, both per-recipient (so a bug can't loop-email one address fifty times) and per-account (so a compromised session can't spray invites). See `rate-limiting.md`'s "Limits by endpoint class" table for the specific posture.
- Reset and verification links are single-use, short-lived tokens — Better Auth handles the token itself; this layer only needs to not log the raw link anywhere persistent (application logs, error-tracking breadcrumbs).

## Deliverability basics

- SPF, DKIM and DMARC records on the sending domain are not optional — a provider's dashboard will show messages "sent" that never reach an inbox without them. Verify DNS propagation before trusting production volume to a new domain.
- Handle the provider's bounce/complaint webhook: a hard bounce or spam complaint should suppress future sends to that address, not retry indefinitely into a reputation problem.
- Transactional email (verification, reset, invoices, dunning) does not legally require an unsubscribe link in most jurisdictions, but marketing email does. This template's scope is transactional only — do not build a marketing-send/unsubscribe/preference-centre system unless the task explicitly asks for one; say so plainly rather than half-building it alongside the transactional path.

## Testing

| Test | Level | Covers |
| --- | --- | --- |
| A fake `EmailProvider` records calls instead of sending | Unit | Every call site that triggers a send, without a real network call. |
| Rendered template output matches a snapshot | Unit | Template regressions (a broken variable interpolation, a layout change) caught without eyeballing. |
| The verification-email callback sends the verification template with the right recipient and token | Integration | The Better Auth wiring specifically. |
| An invite creates an `invitations` row and triggers exactly one send | Integration | The organisation-invite path. |
| e2e journeys that depend on email (sign-up verification, invite acceptance) read from a test inbox or the provider's sandbox/test mode | e2e | Never assert against real inbox delivery in CI. |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Emails never arrive, provider dashboard shows "sent" | Missing or unpropagated SPF/DKIM/DMARC on the sending domain | Verify DNS records; allow propagation time before testing again. |
| Emails arrive in spam | Same DNS gap, or a new/cold sending domain with no reputation yet | Fix DNS first; warm up volume gradually on a new domain rather than sending at full volume from day one. |
| Nothing sends in development | Provider in sandbox/test mode by default, restricting recipients to verified addresses | Use the provider's test mode and a test inbox rather than fighting sandbox restrictions. |
| Bounce-handling webhook signature fails | Same signature-verification mistake `billing.md` warns against for Stripe — reading a re-serialised body instead of the raw one | Read the raw request body before any JSON parsing, exactly as the billing webhook does. |

## Related references

- `auth.md` — the verification/reset flows this document's callbacks plug into, and the "don't reveal whether an email exists" rule.
- `billing.md` — the webhook-signature pattern this document's bounce handling reuses.
- `subscriptions-and-tagging.md` — the domain events this transport delivers notifications for.
- `invoicing.md` — invoice-PDF email delivery specifically.
- `rate-limiting.md` — send-volume limits that protect deliverability and prevent abuse.
