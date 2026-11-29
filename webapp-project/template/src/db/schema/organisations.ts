import { index, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

import { users } from "./auth";

/**
 * Tenancy tables.
 *
 * WHY an explicit role enum: membership roles are a closed set that the
 * authorisation layer switches on, so Postgres enforces the vocabulary instead
 * of trusting application code to spell "owner" correctly.
 *
 * WHY uuid ids: organisations and memberships leak into URLs and audit logs, so
 * an unguessable, sortable-free id is preferable to a sequence. `defaultRandom()`
 * uses `gen_random_uuid()` (pgcrypto is built into PostgreSQL 13+), which means
 * inserts do not need a round-trip to learn their id.
 *
 * Column names come from `casing: "snake_case"`; index and constraint names are
 * written out so migrations stay stable.
 */

export const organisationRole = pgEnum("organisation_role", ["owner", "admin", "member"]);

export const organisations = pgTable(
  "organisations",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    // Slugs appear in URLs, so they are the public unique handle.
    slug: text().notNull(),
    logo: text(),
    plan: text().notNull().default("free"),
    // Set once the org starts a Stripe checkout; unique so one Stripe customer
    // cannot be claimed by two tenants.
    stripeCustomerId: text(),
    // Opaque JSON blob Better Auth's organisation plugin writes. It is a column
    // rather than a table because the plugin only ever reads and replaces it
    // wholesale, and every read that matters goes through the typed columns.
    metadata: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Soft delete: billing history and audit trails must survive a "deleted" org.
    deletedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    unique("organisations_slug_unique").on(table.slug),
    unique("organisations_stripe_customer_id_unique").on(table.stripeCustomerId),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    id: uuid().primaryKey().defaultRandom(),
    organisationId: uuid()
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: organisationRole().notNull().default("member"),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // A user holds at most one role per organisation; this constraint is also
    // what makes `onConflictDoUpdate` the correct way to change a role.
    unique("memberships_organisation_id_user_id_unique").on(table.organisationId, table.userId),
    // The PK side is already covered by the unique constraint above; this index
    // serves "which organisations does this user belong to?" (the org switcher).
    index("memberships_user_id_idx").on(table.userId),
  ],
);

/**
 * Pending invitations.
 *
 * Better Auth's organisation plugin writes this table when an owner invites a
 * colleague, and it validates the schema at request time: a deployment without
 * it fails every organisation endpoint with SCHEMA_MISMATCH. Column names are
 * the plugin's own (`organizationId`, `inviterId`) rather than this app's
 * British spelling, because a rename here would only be undone by a `fields`
 * mapping in `src/server/auth/index.ts`, and there is nothing to gain from
 * keeping two names for one column.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: text().primaryKey(),
    organizationId: uuid()
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    email: text().notNull(),
    role: organisationRole().notNull().default("member"),
    // The plugin's own vocabulary: pending | accepted | rejected | canceled.
    status: text().notNull().default("pending"),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    inviterId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // "Which invitations are outstanding for this address?" - the question the
    // accept-invitation flow asks on every page load.
    index("invitations_email_idx").on(table.email),
    // The plugin lists invitations per organisation, newest first.
    index("invitations_organization_id_idx").on(table.organizationId),
  ],
);

export type Organisation = typeof organisations.$inferSelect;
export type NewOrganisation = typeof organisations.$inferInsert;
export type Membership = typeof memberships.$inferSelect;
export type NewMembership = typeof memberships.$inferInsert;
export type Invitation = typeof invitations.$inferSelect;
export type NewInvitation = typeof invitations.$inferInsert;
/**
 * Roles as a value, not only a type.
 *
 * WHY both: a type union is erased at build time, so route guards could not write
 * `[MemberRole.owner, MemberRole.admin]` without repeating the string literals and
 * losing the guarantee that they still exist in the enum. Declaring the const next
 * to the type (TypeScript keeps the value and type namespaces apart) makes the
 * spelling checked by `satisfies` and consumed as a value at the same time.
 */
export const MemberRole = {
  owner: "owner",
  admin: "admin",
  member: "member",
} as const satisfies Record<string, (typeof organisationRole.enumValues)[number]>;

export type MemberRole = (typeof organisationRole.enumValues)[number];
