# Invoicing and PDF Documents

Server-generated, immutable invoice PDFs and credit notes, integrated with the subscription and payment layers in `subscriptions-and-tagging.md` and `billing.md`.

Use this document whenever the task requires issuing a commercial invoice a customer can download — not merely a payment receipt. Skip it for a product that only needs Stripe's own hosted receipt email; that is a legitimate, much smaller answer to "the customer needs proof of payment," and building the system below for it is overhead nothing asked for.

## Core principle: issued means immutable

An invoice, once issued, is a legal-adjacent document. Nothing about it — the amount, the line items, the customer's billing name, the business's own details — may change after the fact through an ordinary update. A correction is a new document (a credit note) that references the original, never an `UPDATE invoices SET ...` on an issued row. This single rule shapes most of the schema below: customer and business details are snapshotted onto the invoice at issuance, not read live through a join, specifically so that editing a company's address next month does not rewrite what last month's invoice says it was.

## Invoice lifecycle

| Status | Meaning | Who sets it |
| --- | --- | --- |
| `draft` | Being assembled, not yet numbered or customer-visible | The generator, before issuance |
| `pending` | Numbered and finalised, awaiting the trigger to issue (e.g. payment confirmation) | The generator |
| `issued` | Customer-visible, immutable, due date active | The issuance step |
| `open` | Issued, no payment recorded yet | Default post-issuance state |
| `partially_paid` | Some but not all of the total reconciled | Payment reconciliation |
| `paid` | Fully reconciled | Payment reconciliation |
| `overdue` | Issued, outstanding balance, due date passed | The overdue sweep job |
| `void` | Cancelled before being paid; number is never reused | An authorised admin action |
| `uncollectible` | Written off; distinct from void — the debt was real and abandoned, not cancelled | An authorised admin action |
| `refunded` | Fully reconciled, then fully refunded | Payment reconciliation, after a refund |

Model transitions as a small explicit table (`{from: ["open", "partially_paid"], to: "paid", ...}`), the same pattern as the subscription lifecycle in `subscriptions-and-tagging.md` — an invoice-status setter that accepts an arbitrary `(id, newStatus)` pair without checking the current status is how a `void` invoice ends up `paid`. Invoice status, payment reconciliation status and the owning subscription's status are three separate fields updated by three different triggers; do not collapse them.

## Automatic generation: event-driven and idempotent

An invoice is generated in reaction to a `subscription_events` row (initial purchase, renewal, upgrade/downgrade, lifetime purchase) or an explicit admin action (manual charge, manual invoice) — never polled or recomputed speculatively. The handler is keyed so that redelivering the same triggering event (a retried webhook, a re-run background job) produces zero new invoices, not a duplicate: look up an existing invoice by `(subscription_id, billing_period_start, billing_period_end)` or by an explicit idempotency key carried on the event before creating a new row.

Make the "invoice before or after payment" ordering a configuration flag on the billing duration or subscription level (`invoice_before_payment: boolean`), not an assumption baked into one code path — a lifetime purchase might invoice immediately and collect payment against it, while a net-30 enterprise invoice is issued with no payment yet.

## Data model

| Table | Purpose | Key columns |
| --- | --- | --- |
| `invoices` | The invoice header | `id`, `invoice_number` (see numbering below), `status`, `subscription_id`, `user_id`/`organisation_id`, `currency`, `issued_at`, `due_at`, `billing_period_start`, `billing_period_end`, `subtotal_minor_units`, `discount_minor_units`, `tax_minor_units`, `total_minor_units`, `amount_paid_minor_units`, `balance_minor_units`, snapshotted customer fields (`customer_name`, `customer_billing_email`, `customer_billing_address`, `customer_company_name`, `customer_tax_id`), snapshotted seller fields (`seller_name`, `seller_address`, `seller_tax_id`), `notes`, `metadata` |
| `invoice_line_items` | Itemised charges | `id`, `invoice_id`, `description`, `product_ref`, `subscription_level_id` (nullable), `subscription_duration_id` (nullable), `quantity`, `unit_price_minor_units`, `discount_minor_units`, `tax_rate_bp` (basis points, not a float), `tax_amount_minor_units`, `line_total_minor_units`, `metadata` |
| `invoice_number_sequences` | Concurrency-safe numbering | `id`, `scope` (e.g. business entity or financial year), `prefix`, `next_number` |
| `invoice_tax_breakdowns` | Per-rate tax subtotal, for jurisdictions with multiple simultaneous rates | `invoice_id`, `tax_rate_bp`, `tax_label` (e.g. `GST 9%`), `taxable_amount_minor_units`, `tax_amount_minor_units` |
| `invoice_documents` | Generated PDF metadata | `invoice_id`, `storage_provider`, `object_key`, `file_name`, `mime_type`, `file_size_bytes`, `template_version`, `checksum_sha256`, `generation_status` (`pending` \| `generated` \| `failed`), `generated_at` |
| `invoice_templates` | Template catalogue, versioned | `id`, `name`, `version`, `is_active`, template content/reference |
| `credit_notes` | Credits and refund documents | `id`, `credit_note_number`, `original_invoice_id`, `reason`, `issued_at`, `subtotal_minor_units`, `tax_minor_units`, `total_minor_units`, `metadata` |
| `credit_note_line_items` | Mirrors `invoice_line_items` | same shape, scoped to `credit_note_id` |
| `invoice_payments` | Reconciled transactions against an invoice | `id`, `invoice_id`, `payment_provider`, `payment_provider_transaction_id`, `amount_minor_units`, `currency`, `received_at`, `is_refund` (bool) |
| `business_billing_profiles` | Seller identity, for multi-brand/multi-entity deployments | `id`, `name`, `address`, `tax_id`, `logo`, `footer_text` |
| `customer_billing_profiles` | Customer billing defaults, read at generation time then snapshotted | `user_id`/`organisation_id`, `billing_name`, `billing_email`, `billing_address`, `company_name`, `tax_id` |

All monetary columns are integer minor units (cents, pence) with an explicit `currency` column alongside — never a `numeric`/`float` major-units column and never a currency-less amount. `tax_rate_bp` (e.g. `900` for 9%) avoids the classic `0.09` float-rounding mismatch between a rate and a computed amount.

Use a database transaction around invoice creation, number allocation and line-item insertion: a crash between allocating a number and writing the row must not leave a gap silently reused by the next invoice, nor leave a numbered invoice with no line items.

## Line items and totals

A line item may reference a `subscription_level_id`/`subscription_duration_id` (for subscription charges) or neither (for an ad hoc manual charge). Compute `line_total_minor_units` from `quantity * unit_price_minor_units - discount_minor_units`, then tax on the discounted amount, then sum line totals plus tax into the invoice header's `subtotal`/`tax`/`total`. Persist every computed amount on write — do not recompute totals from line items at read time, because a later line-item edit (which should not be possible on an issued invoice anyway) must not silently change a displayed total that a customer has already seen.

## PDF generation

Generate the PDF server-side, at issuance, from the already-persisted invoice row — never from a client-side print dialog or a screenshot of an HTML page. A browser print is not reproducible (depends on the viewer's browser, zoom, installed fonts) and is not an artefact you can store, checksum or re-serve identically later; an official financial document needs both.

**Library choice for this stack:** prefer `@react-pdf/renderer` — it composes PDF layout from React components (`Document`/`Page`/`View`/`Text`), which keeps template authors inside the existing component and TypeScript conventions, needs no headless browser in the deploy target, and handles multi-page pagination and font embedding natively. Reach for Playwright-plus-Chromium HTML-to-PDF rendering instead only when the invoice template is genuinely easier to express as styled HTML/CSS than as `@react-pdf/renderer`'s component model (e.g. reusing an existing complex HTML email template) — it works, but costs a Chromium runtime in the deployment environment, which is meaningfully heavier on a serverless/edge-adjacent deploy target (see `deployment.md`). Either way, put the choice behind a `PdfRenderer` interface (`render(invoice, template) => Buffer`) exactly as `billing.md`'s `BillingProvider` isolates Stripe — the invoice business logic must not import the PDF library directly.

The template receives the already-snapshotted invoice data (never re-fetches the customer or business profile), and is selected and versioned (`invoice_documents.template_version`) so that regenerating an old invoice reproduces the document it originally was, not whatever the current template happens to render — pin the template version on the invoice at issuance time.

Required content: business branding/logo, seller details, customer billing details, invoice number, issue and due dates, billing period, itemised charges with tax and discounts, subtotal, total, amount paid, outstanding balance, payment instructions, and a configurable footer. Handle multi-page pagination for long line-item lists, locale-aware date and currency formatting, and non-ASCII customer/product names (embed a Unicode-covering font — the default PDF base fonts do not cover most non-Latin scripts).

## Storage

Store the generated PDF through an object-storage abstraction (`PdfStorage.put(key, buffer) => { url }`), with S3, Cloudflare R2, Google Cloud Storage and Azure Blob as interchangeable backends and local filesystem storage only for development — the same provider-abstraction shape as `BillingProvider`, so swapping storage vendors touches one adapter, not the invoice service. Persist the metadata row (`invoice_documents`) alongside the object: storage provider, key, file name, MIME type, size, template version and a SHA-256 checksum, so integrity and provenance are both answerable without re-downloading the file.

Invoice PDFs are never public objects. Serve them through an authenticated application route that checks the requester owns (or administers) the invoice, then streams or redirects to a short-lived signed URL — a long-lived or unsigned storage URL for a document containing someone's billing address and purchase history is a real information leak. Support regeneration (template fix, corrupted object) as a new write to `invoice_documents` plus a fresh object; never mutate or delete the artefact that was actually handed to the customer at issuance unless regenerating deliberately supersedes it under an audited admin action.

## Invoice numbering

Never expose a database auto-increment `id` as the invoice number — a competitor or customer reading `INV-000002` next to `INV-000047` learns your sales volume, and a gap looks like a missing invoice even when it is only a cancelled draft. Allocate numbers from `invoice_number_sequences`, scoped per business entity (and per financial year, where required by local practice), with the increment done inside the same transaction as invoice creation using a row lock (`SELECT ... FOR UPDATE` on the sequence row, or the database's native atomic-increment primitive) so concurrent invoice creation cannot allocate the same number twice. A voided invoice keeps its number forever; the next invoice still gets the next number in sequence, not the reused one.

## Tax and currency

Use integer minor units and basis-point rates throughout, as in the data model above; never binary floating point for a monetary amount — `0.1 + 0.2` not equalling `0.3` is not a theoretical concern in a ledger that has to reconcile to the cent. Where the runtime needs fractional-cent intermediate precision (e.g. a tax calculation before rounding), use a decimal library (`decimal.js` or equivalent) for the arithmetic and round to the currency's minor unit only at the point of persisting or displaying an amount.

Tax configuration is data (a `tax_rates` table or equivalent: jurisdiction, label, rate, inclusive/exclusive, effective dates), not a hardcoded percentage — a Singapore-registered business needs a configurable GST rate (and its registration number on every invoice) exactly as a US or EU business needs its own jurisdiction's rate, and the rate changes over time (GST rate changes are a real, recurring event, not a hypothetical). Persist the tax rate(s) actually applied onto the invoice (`invoice_tax_breakdowns`) at issuance so a later rate change never alters a historical invoice's tax figure. Support both tax-inclusive and tax-exclusive pricing display, and multiple simultaneous rates on one invoice where the jurisdiction requires it (e.g. a reduced rate on some line items).

## Credit notes and refunds

A refund or correction against an issued invoice is a new `credit_notes` row referencing the original invoice, with its own number (from the same numbering discipline), its own line items (full or partial), its own issued date and its own PDF — generated through the identical document-generation path as an invoice. Never edit the original invoice's amounts or line items to reflect a refund; the original is what was actually issued, and the credit note is what changed since. Support full and partial credits/refunds, and void an invoice outright only where it is legally permissible to do so (typically: before any payment has been collected against it) rather than always crediting.

## Payment reconciliation

Every reconciled payment or refund against an invoice is an `invoice_payments` row (one invoice may have several: a deposit, a balance payment, a later partial refund). Derive the invoice's status from the sum of its (non-refund) `invoice_payments` rows against its total, computed on write and cached on the invoice header for fast reads:

| Condition | Status |
| --- | --- |
| `amount_paid == 0` | `open` |
| `0 < amount_paid < total` | `partially_paid` |
| `amount_paid >= total` | `paid` |
| `open` or `partially_paid` and `due_at` has passed | `overdue` |

Handle an overpayment explicitly (clamp `balance` at zero and record the excess, rather than letting a negative balance silently appear) and make reconciliation idempotent — the same payment-provider webhook delivered twice must produce one `invoice_payments` row, using the provider's transaction id as the natural idempotency key, exactly as webhook handling in `billing.md` already requires.

## Notifications

Invoice issued, payment due (a configurable number of days before `due_at`), payment received, payment failed, invoice overdue, credit note issued, refund processed — each a notification event through whatever notification mechanism the application already uses, with the invoice PDF attachable where the channel supports attachments. Put the provider behind the same kind of adapter as billing and storage; invoice generation must not import a specific email SDK directly.

## Admin and customer interfaces

**Admin:** list/search/filter invoices (customer, subscription, invoice status, payment status, date range), an invoice detail view (full breakdown, payment history, PDF, audit history), manual invoice creation and issuance, manual payment recording, credit-note issuance, void (where permissible), and controlled PDF regeneration.

**Customer-facing billing portal:** invoice list and detail, PDF download, payment and credit-note history, outstanding balance, and billing-detail updates that apply to *future* invoices only (never to an already-issued one). Scope every query by the authenticated user/organisation — an invoice detail or PDF-download route that trusts an invoice id from the URL without checking ownership is a direct path to one customer reading another's billing history.

## Testing

| Test | Level | Covers |
| --- | --- | --- |
| Generation for each trigger (initial purchase, renewal, upgrade/downgrade, lifetime, manual) | Unit/integration | The event → invoice mapping |
| Line-item math: multiple items, discounts, tax-inclusive vs. exclusive, multiple tax rates, multiple currencies | Unit | Totals computation |
| Payment math: partial payment, full payment, overpayment, refund, multiple transactions against one invoice | Unit | Reconciliation state derivation |
| Duplicate triggering event produces no duplicate invoice | Integration | Idempotent generation |
| Concurrent invoice creation allocates distinct, gapless (for non-void) numbers | Integration | The numbering sequence under contention |
| PDF contains the correct number, dates, customer, line items, totals | Integration | Rendered-document assertions (parse the generated PDF's text layer) |
| Multi-page invoice paginates correctly; non-ASCII customer/product name renders | Integration | Template robustness |
| Regenerating an invoice reproduces the original template version's output | Integration | Template-version pinning |
| Renaming/deleting a referenced subscription level does not change an already-issued invoice | Integration | Snapshot immutability |
| Storage failure, PDF generation failure, notification-send failure are retried, not silently swallowed | Integration | Failure-path handling |

Ensure invoice generation is deterministic for a given invoice snapshot plus template version — a template render is a pure function of its input, so the same input twice produces byte-identical output (modulo an explicit generation timestamp field, if the template includes one).

## Integration with subscriptions

The four workflows below are the concrete sequencing of `subscriptions-and-tagging.md` plus this document; nothing here introduces a new system, only the ordering between the two:

- **New purchase** — level + duration selected → price resolved → invoice generated (`pending`) → payment processed → reconciled → invoice `paid` → subscription activated → tags assigned → entitlements activated → PDF generated and made available.
- **Renewal** — period approaches end → renewal charge calculated → invoice generated per the billing-before/after-payment policy → payment collected → invoice status updated → subscription period extended → tags/entitlements re-synced → PDF available.
- **Failed payment** — payment attempt fails → `invoice_payments` records the failure → invoice stays `open`/`overdue` → subscription enters its grace-period lifecycle state (not immediately suspended — see `subscriptions-and-tagging.md`) → tags updated → customer notified → retry scheduled.
- **Lifetime purchase** — one-time invoice generated → payment processed → invoice `paid` → subscription activated with the explicit `lifetime` duration → lifetime tags and entitlements granted → no renewal job ever matches this subscription.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Invoice total changed after a customer already saw it | Totals recomputed from line items at read time instead of persisted at write time | Persist every computed total on write; never recompute from mutable joins. |
| Two invoices got the same number under load | Number allocation not transactional with invoice creation | Lock the sequence row (or use an atomic increment) inside the same transaction. |
| Old invoice's tax amount changed after a tax-rate update | Tax rate read live instead of snapshotted | Persist the applied rate(s) in `invoice_tax_breakdowns` at issuance. |
| Regenerated PDF looks different from the one the customer downloaded | Template was edited in place, not versioned | Version templates; pin `template_version` on the invoice at issuance. |
| Customer can view another customer's invoice via a guessed URL | Invoice route did not check ownership | Scope every invoice query by the authenticated user/organisation. |
| Duplicate invoice from a retried webhook | Generation not keyed by an idempotency reference | Look up by `(subscription_id, billing_period)` or an explicit idempotency key before inserting. |
| Floating-point cent rounding drift on totals | `numeric`/float used for money | Switch to integer minor units (and a decimal library for intermediate tax math). |

## Related references

- `subscriptions-and-tagging.md` — the subscription, duration and payment-provider abstraction this module invoices against.
- `billing.md` — the bundled template's Stripe webhook and checkout flow; invoice generation hooks the same events.
- `security.md` — authenticated document access, audit logging for admin overrides.
- `deployment.md` — object-storage provisioning, and the runtime-weight trade-off between `@react-pdf/renderer` and a Chromium-based renderer.
- `testing.md` — coverage thresholds and fixture conventions this module's tests follow.
- `email.md` — attaching and delivering the generated PDF; this document only generates it.
- `background-jobs.md` — PDF generation and delivery as retryable, triggered async work, not something an HTTP response should wait on.
- `audit-logging.md` — invoice void, manual payment recording and credit-note issuance are exactly the "privileged action" this document's admin interface requires auditing.
