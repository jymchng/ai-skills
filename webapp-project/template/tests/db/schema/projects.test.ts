import { getTableColumns, getTableName } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  type NewProject,
  type Project,
  ProjectStatus,
  projectStatus,
  projects,
} from "../../../src/db/schema/projects";

/**
 * The projects table is the tenant boundary of the whole app: every query is
 * filtered by `organisationId` and the dashboard sort rides on an index. These
 * assertions are cheap and catch a dropped column, a lost `notNull` or a lost
 * cascade before anything reaches a migration.
 */
describe("projects table", () => {
  it("is bound to the expected physical table", () => {
    expect(getTableName(projects)).toBe("projects");
  });

  it("exposes exactly the agreed columns", () => {
    const columns = getTableColumns(projects);

    expect(Object.keys(columns).sort()).toEqual([
      "createdAt",
      "createdBy",
      "deletedAt",
      "description",
      "id",
      "name",
      "organisationId",
      "status",
      "updatedAt",
    ]);
  });

  it("keeps the required columns non-nullable and the optional ones nullable", () => {
    const columns = getTableColumns(projects);

    expect(columns.organisationId.notNull).toBe(true);
    expect(columns.name.notNull).toBe(true);
    expect(columns.status.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);

    expect(columns.description.notNull).toBe(false);
    expect(columns.createdBy.notNull).toBe(false);
    expect(columns.deletedAt.notNull).toBe(false);
  });

  it("generates ids and timestamps and defaults new rows to active", () => {
    const columns = getTableColumns(projects);

    expect(columns.id.primary).toBe(true);
    expect(columns.id.hasDefault).toBe(true);
    expect(columns.createdAt.hasDefault).toBe(true);
    expect(columns.updatedAt.hasDefault).toBe(true);
    expect(columns.status.default).toBe("active");
  });

  it("cascades deletes from the owning organisation and orphans on a deleted author", () => {
    const columns = getTableColumns(projects);
    const { foreignKeys } = getTableConfig(projects);

    // `reference()` is what resolves the lazy table callback, so comparing the
    // targets here is also what proves the two foreign keys point where they say.
    expect(
      foreignKeys.map((key) => {
        const reference = key.reference();
        return {
          columns: reference.columns.map((column) => column.name),
          onDelete: key.onDelete,
          table: getTableName(reference.foreignTable),
        };
      }),
    ).toEqual([
      { columns: [columns.organisationId.name], onDelete: "cascade", table: "organisations" },
      { columns: [columns.createdBy.name], onDelete: "set null", table: "users" },
    ]);
  });

  it("indexes the dashboard list and the status filter", () => {
    const { indexes } = getTableConfig(projects);

    expect(indexes.map((index) => index.config.name).sort()).toEqual([
      "projects_organisation_id_created_at_idx",
      "projects_organisation_id_status_idx",
    ]);
  });
});

describe("projectStatus", () => {
  it("is a postgres enum with the three lifecycle values", () => {
    expect(projectStatus.enumName).toBe("project_status");
    expect(projectStatus.enumValues).toEqual(["active", "archived", "completed"]);
  });

  it("mirrors the enum so UI code never hard-codes a string", () => {
    expect(Object.keys(ProjectStatus)).toEqual([...projectStatus.enumValues]);
    expect(new Set(Object.values(ProjectStatus))).toEqual(new Set(projectStatus.enumValues));
  });

  it("types the table and the row shape consistently", () => {
    expectTypeOf<Project["status"]>().toEqualTypeOf<ProjectStatus>();
    expectTypeOf<NewProject["status"]>().toEqualTypeOf<ProjectStatus | undefined>();

    const status: ProjectStatus = ProjectStatus.active;
    expect(status).toBe("active");
  });
});
