import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createIntegrationContext,
  truncateAll,
  type IntegrationContext,
} from "./helpers";

const PROJECTS = "/api/v1/projects";

interface ProjectBody {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

interface Page {
  items: ProjectBody[];
  nextCursor: string | null;
}

describe("projects API against PostgreSQL", () => {
  let context: IntegrationContext;

  beforeAll(async () => {
    context = await createIntegrationContext();
  });

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    await truncateAll(context.database);
  });

  const request = (
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    payload?: object,
  ) =>
    context.application.app.inject({
      method,
      url,
      ...(payload === undefined ? {} : { payload }),
    });

  it("runs the full create, read, update, delete lifecycle", async () => {
    const created = await request("POST", PROJECTS, {
      name: "Atlas",
      description: "First",
    });
    expect(created.statusCode).toBe(201);
    const project = created.json<ProjectBody>();
    expect(project).toMatchObject({ name: "Atlas", description: "First" });

    const fetched = await request("GET", `${PROJECTS}/${project.id}`);
    expect(fetched.json()).toEqual(project);

    const patched = await request("PATCH", `${PROJECTS}/${project.id}`, {
      name: "Atlas II",
    });
    const updated = patched.json<ProjectBody>();
    expect(patched.statusCode).toBe(200);
    expect(updated).toMatchObject({ name: "Atlas II", description: "First" });
    expect(Date.parse(updated.updatedAt)).toBeGreaterThanOrEqual(
      Date.parse(project.updatedAt),
    );
    expect(updated.createdAt).toBe(project.createdAt);

    expect((await request("DELETE", `${PROJECTS}/${project.id}`)).statusCode).toBe(204);
    expect((await request("GET", `${PROJECTS}/${project.id}`)).statusCode).toBe(404);
  });

  it("enforces unique names through the database constraint", async () => {
    await request("POST", PROJECTS, { name: "Atlas" });

    const duplicate = await request("POST", PROJECTS, { name: "Atlas" });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json<{ error: { code: string } }>().error.code).toBe("CONFLICT");

    const other = (
      await request("POST", PROJECTS, { name: "Borealis" })
    ).json<ProjectBody>();
    const rename = await request("PATCH", `${PROJECTS}/${other.id}`, { name: "Atlas" });
    expect(rename.statusCode).toBe(409);
  });

  it("answers 404 when updating or deleting a project that does not exist", async () => {
    const id = "22222222-2222-4222-8222-222222222222";
    expect((await request("PATCH", `${PROJECTS}/${id}`, { name: "x" })).statusCode).toBe(
      404,
    );
    expect((await request("DELETE", `${PROJECTS}/${id}`)).statusCode).toBe(404);
  });

  it("returns every row exactly once, in database order, across pages", async () => {
    // Created back to back, so many rows share a millisecond and the id tie-breaker matters.
    const names = Array.from(
      { length: 37 },
      (_, index) => `Project ${String(index).padStart(2, "0")}`,
    );
    for (const name of names) {
      expect((await request("POST", PROJECTS, { name })).statusCode).toBe(201);
    }

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query: string = cursor === null ? "limit=10" : `limit=10&cursor=${cursor}`;
      const page: Page = (await request("GET", `${PROJECTS}?${query}`)).json<Page>();
      seen.push(...page.items.map((item) => item.name));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor !== null && pages < 20);

    const expected = await context.database.db.execute<{ name: string }>(
      sql`select name from projects order by created_at desc, id desc`,
    );

    expect(pages).toBe(4);
    expect(new Set(seen).size).toBe(names.length);
    expect(seen).toEqual(expected.map((row) => row.name));
  });

  it("rejects a forged cursor without touching the database", async () => {
    const forged = Buffer.from(
      JSON.stringify({ createdAt: "now()", id: "1 or 1=1" }),
    ).toString("base64url");
    const response = await request("GET", `${PROJECTS}?cursor=${forged}`);

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("treats SQL metacharacters in names as data", async () => {
    const hostile = `x'); drop table projects; --`;
    const created = await request("POST", PROJECTS, { name: hostile });

    expect(created.statusCode).toBe(201);
    expect(created.json<ProjectBody>().name).toBe(hostile);
    expect((await request("GET", PROJECTS)).json<Page>().items).toHaveLength(1);
  });
});
