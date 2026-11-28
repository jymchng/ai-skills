/**
 * Tenant lookups that every server entry point needs.
 *
 * WHY a service module rather than inline queries: pages, Server Actions and
 * route handlers all have to answer "which organisation is this slug, and may
 * this user touch it?". Answering it in one place is what keeps the soft-delete
 * predicate (`deleted_at IS NULL`) from being forgotten in one of the three.
 */

import "server-only";

import { and, eq, isNull } from "drizzle-orm";

import { db, type Db } from "@/db";
import { memberships, organisations } from "@/db/schema";
import type { Role } from "@/server/auth/permissions";

/** The columns of an organisation that are safe to render or serialise. */
export interface OrganisationSummary {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
}

/** Lets a caller swap the connection (integration test, transaction). */
export interface DatabaseOption {
  readonly database?: Db | undefined;
}

/**
 * Resolve a public slug to its organisation.
 *
 * Returns `null` for a soft-deleted organisation as well as for an unknown one:
 * a deleted tenant must not be reachable through its old URL, and callers should
 * answer 404 for both without telling the caller which case it was.
 */
export async function findOrganisationBySlug(
  slug: string,
  { database = db }: DatabaseOption = {},
): Promise<OrganisationSummary | null> {
  const [row] = await database
    .select({ id: organisations.id, name: organisations.name, slug: organisations.slug })
    .from(organisations)
    .where(and(eq(organisations.slug, slug), isNull(organisations.deletedAt)))
    .limit(1);

  return row ?? null;
}

/** The caller's role in one organisation, or `null` when they are not a member. */
export async function findMembershipRole({
  organisationId,
  userId,
  database = db,
}: {
  readonly organisationId: string;
  readonly userId: string;
} & DatabaseOption): Promise<Role | null> {
  const [row] = await database
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.organisationId, organisationId), eq(memberships.userId, userId)))
    .limit(1);

  return row?.role ?? null;
}
