import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createTestDatabase, hasTestDatabase, truncateAll } from "../../../tests/db";
import { organisations, projects, users } from "@/db/schema";
import {
  PROJECT_PAGE_SIZE,
  findProject,
  insertProject,
  listProjects,
  updateProjectStatus,
} from "./projects";

/**
 * WHY a real database: `listProjects` is defined by its WHERE clause. A mocked
 * Drizzle client would happily "return" rows for a query that forgot the tenant
 * predicate, so the only assertion worth making is the one Postgres answers.
 */
describe.skipIf(!hasTestDatabase)("projects service", () => {
  const { database, close } = createTestDatabase();

  afterAll(async () => {
    await truncateAll({ database });
    await close();
  });

  beforeEach(async () => {
    await truncateAll({ database });
  });

  async function seedTenant(slug = "acme") {
    const [user] = await database
      .insert(users)
      .values({ id: crypto.randomUUID(), name: "Owner", email: `${slug}@example.test` })
      .returning({ id: users.id });
    const [organisation] = await database
      .insert(organisations)
      .values({ name: slug, slug })
      .returning({ id: organisations.id });

    if (!user || !organisation) throw new Error("seed failed");

    return { userId: user.id, organisationId: organisation.id };
  }

  it("returns page 1 of 1 for an empty organisation", async () => {
    const { organisationId } = await seedTenant();

    const page = await listProjects({ organisationId, database });

    expect(page).toMatchObject({ items: [], page: 1, pageSize: PROJECT_PAGE_SIZE, total: 0 });
    expect(page.totalPages).toBe(1);
  });

  it("never lists another tenant's projects", async () => {
    const acme = await seedTenant("acme");
    const other = await seedTenant("other");

    await insertProject({ organisationId: acme.organisationId, name: "Acme only", database });
    await insertProject({ organisationId: other.organisationId, name: "Other only", database });

    const page = await listProjects({ organisationId: acme.organisationId, database });

    expect(page.items.map((item) => item.name)).toEqual(["Acme only"]);
    expect(page.total).toBe(1);
  });

  it("filters by status and clamps a hostile page size", async () => {
    const { organisationId } = await seedTenant();
    await insertProject({ organisationId, name: "Active", database });
    await insertProject({ organisationId, name: "Done", status: "completed", database });

    const active = await listProjects({ organisationId, status: "active", database });
    expect(active.items.map((item) => item.name)).toEqual(["Active"]);

    const clamped = await listProjects({ organisationId, pageSize: 1000, database });
    expect(clamped.pageSize).toBe(100);
  });

  it("finds a project only inside its tenant", async () => {
    const acme = await seedTenant("acme");
    const other = await seedTenant("other");
    const project = await insertProject({
      organisationId: acme.organisationId,
      name: "Website",
      description: "Refresh",
      createdBy: acme.userId,
      database,
    });

    expect(project).not.toBeNull();
    await expect(
      findProject({ organisationId: other.organisationId, projectId: project!.id, database }),
    ).resolves.toBeNull();
    await expect(
      findProject({ organisationId: acme.organisationId, projectId: project!.id, database }),
    ).resolves.toMatchObject({ name: "Website", description: "Refresh" });
  });

  it("updates a status and bumps updatedAt, but only for the owning tenant", async () => {
    const acme = await seedTenant("acme");
    const other = await seedTenant("other");
    const project = await insertProject({
      organisationId: acme.organisationId,
      name: "Ship it",
      database,
    });

    await expect(
      updateProjectStatus({
        organisationId: other.organisationId,
        projectId: project!.id,
        status: "archived",
        database,
      }),
    ).resolves.toBeNull();

    const updated = await updateProjectStatus({
      organisationId: acme.organisationId,
      projectId: project!.id,
      status: "completed",
      database,
    });

    expect(updated?.status).toBe("completed");
    expect(updated!.updatedAt.getTime()).toBeGreaterThanOrEqual(project!.updatedAt.getTime());
  });

  it("hides soft-deleted rows from every read path", async () => {
    const { organisationId } = await seedTenant();
    const project = await insertProject({ organisationId, name: "Gone", database });

    await database
      .update(projects)
      .set({ deletedAt: new Date() })
      .where(eq(projects.id, project!.id));

    await expect(listProjects({ organisationId, database })).resolves.toMatchObject({ total: 0 });
    await expect(
      findProject({ organisationId, projectId: project!.id, database }),
    ).resolves.toBeNull();
  });
});
