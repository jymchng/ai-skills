# Audit Logging

An append-only record of who did what, for a template whose own documents already promise one and don't deliver it.

`security.md`'s checklist and `subscriptions-and-tagging.md`'s security section both say privileged actions "must be audited." Neither ships an `audit_log` table or a write path. This document is that missing piece.

## Data model

```ts
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid().primaryKey().defaultRandom(),
    actorId: text(), // null for system-initiated actions
    actorType: auditActorType().notNull(), // "user" | "system" | "api_key"
    organisationId: uuid().references(() => organisations.id),
    action: text().notNull(), // "subscription.level_changed", "member.role_updated", ...
    resourceType: text().notNull(),
    resourceId: text().notNull(),
    before: jsonb(), // snapshot before the change; null for a create
    after: jsonb(), // snapshot after the change; null for a delete
    ipAddress: text(),
    userAgent: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_log_organisation_id_idx").on(table.organisationId, table.createdAt),
    index("audit_log_resource_idx").on(table.resourceType, table.resourceId),
    index("audit_log_actor_id_idx").on(table.actorId),
  ],
);
```

No `updatedAt`. No update path, no delete path in application code. The table is written once per event and read many times — the same immutability principle `subscriptions-and-tagging.md` applies to `subscription_history`, generalised to every privileged action rather than just subscription changes.

## Explicit calls, not implicit capture

Two ways to populate this table: a database trigger that fires on every write to a privileged table, or an explicit call at each privileged call site. Use explicit calls.

A trigger catches everything automatically, including writes nobody thought to audit — which sounds like the safer default until the first real audit question arrives: "who did this, and why." A trigger fires inside the database transaction, where there is no concept of "the authenticated user making this request" unless that context is threaded through on every connection (a real but awkward pattern — session variables set per-transaction, easy to forget on one code path and silently lose the actor). An explicit call sits in application code, where the session is already resolved, so recording the actor is a parameter, not a plumbing problem.

The cost is real: a privileged action without an explicit `recordAuditEvent` call is simply not audited, and that is a reviewable gap rather than a safety net. Treat "does this touch an audited resource" as a checklist item in code review, the same way `security.md`'s existing shipping checklist already works.

```ts
// src/server/audit.ts
import "server-only";
import { db } from "@/db";
import { auditLog } from "@/db/schema";

export async function recordAuditEvent(event: {
  actorId: string | null;
  actorType: "user" | "system" | "api_key";
  organisationId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string;
  userAgent?: string;
}): Promise<void> {
  await db.insert(auditLog).values(event);
}
```

Called from the mutation itself, after the write succeeds and inside the same logical operation — a role change, a subscription override, a tag override, a billing action, a data export or deletion:

```ts
export async function changeMemberRole(input: ChangeMemberRoleInput) {
  const context = await requireRole("admin");
  const before = await findMembership(input.membershipId);
  const after = await updateMembershipRole(input.membershipId, input.role);

  await recordAuditEvent({
    actorId: context.user.id,
    actorType: "user",
    organisationId: context.organisation.id,
    action: "member.role_updated",
    resourceType: "membership",
    resourceId: input.membershipId,
    before: { role: before.role },
    after: { role: after.role },
  });

  return after;
}
```

## What belongs in scope

Every action `security.md` and `subscriptions-and-tagging.md` already call out as privileged: role/permission changes, subscription level/duration overrides, manual tag assignment or removal (especially overriding a `managed_by: "system"` tag — `subscriptions-and-tagging.md`'s own security section demands this be audited), billing actions that move money or change what a customer is entitled to, invoice voids and credit notes, and any data export or deletion. Ordinary reads and routine, system-driven tag-sync from a normal subscription event are not in scope — audit the exceptional and the privileged, not every row touched.

## Redaction

`before`/`after` snapshots must never contain a secret — a session token, a password hash, an API key. Snapshot the fields that matter for "what changed" (a role, a status, a price), not the entire row. If a resource genuinely has a sensitive column worth tracking changes to, redact the value in the snapshot (`"***"`) and record only that it changed, not what it changed to or from.

## Access

The audit log is read-only to everyone except a narrow admin capability — exposing it is itself a privileged read, following the same permission-check pattern as every other admin surface in `auth.md`. Never expose it through a generic "list this table" admin endpoint; build a dedicated, filtered query (by actor, resource, organisation, date range) so a support engineer can answer "who did this" without a raw SQL console.

## Retention

Audit data often needs to outlive the operational data it describes — a deleted project's audit trail should not disappear when the project row does (hence `resourceId` as a plain text/uuid column with no cascading foreign key to the resource itself, only to `organisations`, which survives). Decide a retention period deliberately (compliance requirements vary) rather than letting it grow unbounded by default or get swept by an unrelated cleanup job.

## Testing

| Test | Level | Covers |
| --- | --- | --- |
| A privileged action writes exactly one audit row, with the correct actor, action and before/after snapshot | Unit/integration | The call site, not just the helper. |
| A rejected/unauthorised attempt writes nothing | Unit | Audit the action taken, not the attempt to take it — `AuthorisationError` paths short-circuit before `recordAuditEvent` is reached. |
| `before`/`after` snapshots never contain a column on the redaction list | Unit | A test that walks every snapshot a given action can produce, not a visual check. |
| Deleting the resource an audit row refers to does not delete or orphan the audit row incorrectly | Integration | The retention/foreign-key design. |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| "Who did this" has no answer for a known-privileged action | The call site never got a `recordAuditEvent` call | Add it there; this is the known cost of the explicit-call design — treat it as a code-review checklist item. |
| A snapshot contains something sensitive | No redaction applied before the snapshot was built | Build the snapshot from an explicit allow-list of fields, never `{ ...row }`. |
| Audit log grows unbounded with no way to query it usefully | No indexes matching the actual query patterns (by organisation+date, by resource) | Add the composite indexes shown above before the table gets large, not after. |

## Related references

- `security.md` — the checklist item this document implements.
- `subscriptions-and-tagging.md` — the system-managed-vs-manual tag boundary that specifically requires auditing an override.
- `invoicing.md` — invoice voids and credit notes are in scope for this log.
- `database.md` — schema and migration conventions applied to the table above.
