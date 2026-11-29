import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { isUniqueViolation } from "../../src/infrastructure/database/errors";
import { ProjectNameTakenError } from "../../src/modules/projects/errors";
import {
  createDrizzleProjectRepository,
  type ProjectRepository,
} from "../../src/modules/projects/repository";
import { asProjectId } from "../../src/modules/projects/types";
import { buildNewProject } from "../factories/project";
import { openTestDatabase, truncateAll } from "./helpers";

describe("drizzle project repository", () => {
  const database = openTestDatabase();
  let repository: ProjectRepository;

  beforeAll(() => {
    repository = createDrizzleProjectRepository(database.db);
  });

  afterAll(async () => {
    await database.close(1);
  });

  beforeEach(async () => {
    await truncateAll(database);
  });

  it("round-trips a project with millisecond timestamps", async () => {
    const inserted = await repository.insert(buildNewProject({ description: "d" }));
    const found = await repository.findById(inserted.id);

    expect(found).toEqual(inserted);
    expect(inserted.createdAt.getTime()).toBe(Math.trunc(inserted.createdAt.getTime()));
  });

  it("returns null or false for ids that do not exist", async () => {
    const missing = asProjectId("33333333-3333-4333-8333-333333333333");

    expect(await repository.findById(missing)).toBeNull();
    expect(
      await repository.update(missing, { name: "x", updatedAt: new Date() }),
    ).toBeNull();
    expect(await repository.delete(missing)).toBe(false);
  });

  it("maps the unique-name index to a domain error on insert and update", async () => {
    await repository.insert(buildNewProject({ name: "Atlas" }));
    await expect(
      repository.insert(buildNewProject({ name: "Atlas" })),
    ).rejects.toBeInstanceOf(ProjectNameTakenError);

    const other = await repository.insert(buildNewProject({ name: "Borealis" }));
    await expect(
      repository.update(other.id, { name: "Atlas", updatedAt: new Date() }),
    ).rejects.toBeInstanceOf(ProjectNameTakenError);
  });

  it("applies a partial update and leaves other columns alone", async () => {
    const original = await repository.insert(
      buildNewProject({ name: "Atlas", description: "d" }),
    );
    const later = new Date(original.updatedAt.getTime() + 5_000);

    const updated = await repository.update(original.id, {
      description: null,
      updatedAt: later,
    });

    expect(updated).toMatchObject({ name: "Atlas", description: null });
    expect(updated?.updatedAt).toEqual(later);
    expect(updated?.createdAt).toEqual(original.createdAt);
  });

  it("is protected by database constraints even when the service is bypassed", async () => {
    const blank = database.db.execute(sql`insert into projects (name) values ('   ')`);
    await expect(blank).rejects.toSatisfy(
      (error: unknown) =>
        (error as { cause?: { code?: string } }).cause?.code === "23514",
    );

    const tooLong = database.db.execute(
      sql`insert into projects (name) values (${"x".repeat(101)})`,
    );
    await expect(tooLong).rejects.toSatisfy(
      (error: unknown) =>
        (error as { cause?: { code?: string } }).cause?.code === "23514",
    );
  });

  it("raises a unique violation that isUniqueViolation recognises through Drizzle's wrapper", async () => {
    await repository.insert(buildNewProject({ name: "Atlas" }));
    const duplicate = database.db.execute(
      sql`insert into projects (name) values ('Atlas')`,
    );

    await expect(duplicate).rejects.toSatisfy((error: unknown) =>
      isUniqueViolation(error, "projects_name_unique"),
    );
  });

  it("paginates by (created_at, id) without skipping or repeating rows that share a timestamp", async () => {
    // Force identical timestamps: the case where a cursor on created_at alone breaks.
    await database.db.execute(sql`
      insert into projects (name, created_at, updated_at)
      select 'Tied ' || n, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'
      from generate_series(1, 7) as n
    `);

    const seen: string[] = [];
    let after: Parameters<ProjectRepository["list"]>[0]["after"];
    for (let guard = 0; guard < 10; guard += 1) {
      const rows = await repository.list(
        after === undefined ? { limit: 3 } : { limit: 3, after },
      );
      seen.push(...rows.map((row) => row.name));
      const last = rows.at(-1);
      if (rows.length < 3 || last === undefined) {
        break;
      }
      after = { createdAt: last.createdAt, id: last.id };
    }

    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });
});
