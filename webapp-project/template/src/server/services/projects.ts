/**
 * The projects repository.
 *
 * WHY this module exists instead of queries sprinkled through pages and actions:
 * every read here is tenant-scoped *and* soft-delete aware by construction, so a
 * new caller cannot accidentally list another organisation's rows or resurrect a
 * deleted project. The REST route, the list page and the Server Action all go
 * through it, which is also what makes the tenant predicate testable in one place.
 *
 * WHY `database` is injectable: an integration test can hand in a client bound to
 * a throwaway database (or a transaction it rolls back) without patching modules.
 */

import "server-only";

import { and, count, desc, eq, isNull } from "drizzle-orm";

import { db } from "@/db";
import { projects, type ProjectStatus } from "@/db/schema";
import type { Paginated } from "@/types";

import type { DatabaseOption } from "./organisations";

/** Nine per page: three rows of three on the widest grid the dashboard uses. */
export const PROJECT_PAGE_SIZE = 9;

/** The columns safe to send to the browser. */
export interface ProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly status: ProjectStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const projectColumns = {
  id: projects.id,
  name: projects.name,
  description: projects.description,
  status: projects.status,
  createdAt: projects.createdAt,
  updatedAt: projects.updatedAt,
} as const;

export interface ListProjectsInput extends DatabaseOption {
  readonly organisationId: string;
  readonly status?: ProjectStatus | undefined;
  readonly page?: number | undefined;
  readonly pageSize?: number | undefined;
}

/**
 * One page of an organisation's projects, newest first.
 *
 * `totalPages` never drops below 1: an empty list still reads as "page 1 of 1",
 * which is what the pagination UI expects and what avoids a divide-by-zero when
 * the page size is applied to a zero count.
 */
export async function listProjects({
  organisationId,
  status,
  page = 1,
  pageSize = PROJECT_PAGE_SIZE,
  database = db,
}: ListProjectsInput): Promise<Paginated<ProjectSummary>> {
  const safePageSize = Math.min(Math.max(Math.trunc(pageSize), 1), 100);
  const safePage = Math.max(Math.trunc(page), 1);

  const scoped = and(eq(projects.organisationId, organisationId), isNull(projects.deletedAt));
  const filter = status === undefined ? scoped : and(scoped, eq(projects.status, status));

  const [items, totals] = await Promise.all([
    database
      .select(projectColumns)
      .from(projects)
      .where(filter)
      .orderBy(desc(projects.updatedAt))
      .limit(safePageSize)
      .offset((safePage - 1) * safePageSize),
    database.select({ value: count() }).from(projects).where(filter),
  ]);

  const total = totals[0]?.value ?? 0;

  return {
    items,
    page: safePage,
    pageSize: safePageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safePageSize)),
  };
}

/** One project, but only if it belongs to `organisationId`. */
export async function findProject({
  organisationId,
  projectId,
  database = db,
}: {
  readonly organisationId: string;
  readonly projectId: string;
} & DatabaseOption): Promise<ProjectSummary | null> {
  const [row] = await database
    .select(projectColumns)
    .from(projects)
    .where(
      and(
        eq(projects.id, projectId),
        eq(projects.organisationId, organisationId),
        isNull(projects.deletedAt),
      ),
    )
    .limit(1);

  return row ?? null;
}

export interface InsertProjectInput extends DatabaseOption {
  readonly organisationId: string;
  readonly name: string;
  readonly description?: string | null | undefined;
  readonly status?: ProjectStatus | undefined;
  readonly createdBy?: string | null | undefined;
}

/**
 * Insert a project inside one organisation.
 *
 * The organisation id is a required, positional-by-name input: there is no
 * overload that "infers" the tenant, because inferring is how a stray row ends
 * up in the wrong workspace.
 */
export async function insertProject({
  organisationId,
  name,
  description,
  status,
  createdBy,
  database = db,
}: InsertProjectInput): Promise<ProjectSummary | null> {
  const [row] = await database
    .insert(projects)
    .values({
      organisationId,
      name,
      description: description ?? null,
      status: status ?? "active",
      createdBy: createdBy ?? null,
    })
    .returning(projectColumns);

  return row ?? null;
}

/**
 * Change a project's status, scoped to its tenant.
 *
 * `updatedAt` is set explicitly because the schema default only fires on insert;
 * the list is sorted by it, so a status change that did not touch it would leave
 * the row where it was.
 */
export async function updateProjectStatus({
  organisationId,
  projectId,
  status,
  database = db,
}: {
  readonly organisationId: string;
  readonly projectId: string;
  readonly status: ProjectStatus;
} & DatabaseOption): Promise<ProjectSummary | null> {
  const [row] = await database
    .update(projects)
    .set({ status, updatedAt: new Date() })
    .where(
      and(
        eq(projects.id, projectId),
        eq(projects.organisationId, organisationId),
        isNull(projects.deletedAt),
      ),
    )
    .returning(projectColumns);

  return row ?? null;
}
