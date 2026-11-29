import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildTestApp } from "../../fixtures/app";

const PROJECTS = "/api/v1/projects";
const UNKNOWN_ID = "11111111-1111-4111-8111-111111111111";

interface ProjectBody {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

describe("/api/v1/projects", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    ({ app } = await buildTestApp());
  });

  afterEach(async () => {
    await app.close();
  });

  async function create(payload: object) {
    return app.inject({ method: "POST", url: PROJECTS, payload });
  }

  describe("POST", () => {
    it("creates a project and returns 201 with a Location header", async () => {
      const response = await create({ name: "  Atlas  ", description: "First" });
      const body = response.json<ProjectBody>();

      expect(response.statusCode).toBe(201);
      expect(body).toMatchObject({ name: "Atlas", description: "First" });
      expect(response.headers.location).toBe(`${PROJECTS}/${body.id}`);
      expect(new Date(body.createdAt).toISOString()).toBe(body.createdAt);
    });

    it("defaults the description to null", async () => {
      const response = await create({ name: "Atlas" });
      expect(response.json<ProjectBody>().description).toBeNull();
    });

    it.each([
      ["a missing name", {}],
      ["a blank name", { name: "   " }],
      ["a name over 100 characters", { name: "x".repeat(101) }],
      ["a non-string name", { name: 42 }],
      ["an unknown field", { name: "Atlas", owner: "me" }],
    ])("rejects %s with a field-level 400", async (_label, payload) => {
      const response = await create(payload);
      const { error } = response.json<{ error: { code: string; details: unknown[] } }>();

      expect(response.statusCode).toBe(400);
      expect(error.code).toBe("VALIDATION_ERROR");
      expect(error.details.length).toBeGreaterThan(0);
    });

    it("answers 409 for a duplicate name", async () => {
      await create({ name: "Atlas" });
      const response = await create({ name: "Atlas" });

      expect(response.statusCode).toBe(409);
      expect(response.json<{ error: { code: string } }>().error.code).toBe("CONFLICT");
    });

    it("answers 400 for malformed JSON without leaking parser internals", async () => {
      const response = await app.inject({
        method: "POST",
        url: PROJECTS,
        headers: { "content-type": "application/json" },
        payload: "{ not json",
      });

      expect(response.statusCode).toBe(400);
      expect(response.json<{ error: { code: string } }>().error.code).toBe(
        "REQUEST_REJECTED",
      );
    });

    it("answers 413 when the body exceeds the limit", async () => {
      const response = await create({ name: "Atlas", description: "x".repeat(40_000) });
      expect(response.statusCode).toBe(413);
    });
  });

  describe("GET /:id", () => {
    it("returns the project", async () => {
      const created = (await create({ name: "Atlas" })).json<ProjectBody>();
      const response = await app.inject({
        method: "GET",
        url: `${PROJECTS}/${created.id}`,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(created);
    });

    it("answers 404 for an unknown id", async () => {
      const response = await app.inject({
        method: "GET",
        url: `${PROJECTS}/${UNKNOWN_ID}`,
      });
      expect(response.statusCode).toBe(404);
      expect(response.json<{ error: { code: string } }>().error.code).toBe("NOT_FOUND");
    });

    it("answers 400 for an id that is not a UUID", async () => {
      const response = await app.inject({ method: "GET", url: `${PROJECTS}/not-a-uuid` });
      expect(response.statusCode).toBe(400);
      expect(
        response.json<{ error: { details: { path: string }[] } }>().error.details[0]
          ?.path,
      ).toBe("params.id");
    });
  });

  describe("PATCH /:id", () => {
    it("updates the supplied fields", async () => {
      const created = (
        await create({ name: "Atlas", description: "old" })
      ).json<ProjectBody>();
      const response = await app.inject({
        method: "PATCH",
        url: `${PROJECTS}/${created.id}`,
        payload: { description: null },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json<ProjectBody>()).toMatchObject({
        name: "Atlas",
        description: null,
      });
    });

    it("rejects an empty update", async () => {
      const created = (await create({ name: "Atlas" })).json<ProjectBody>();
      const response = await app.inject({
        method: "PATCH",
        url: `${PROJECTS}/${created.id}`,
        payload: {},
      });
      expect(response.statusCode).toBe(400);
    });

    it("answers 404 for an unknown id and 409 for a taken name", async () => {
      const missing = await app.inject({
        method: "PATCH",
        url: `${PROJECTS}/${UNKNOWN_ID}`,
        payload: { name: "x" },
      });
      expect(missing.statusCode).toBe(404);

      await create({ name: "Atlas" });
      const other = (await create({ name: "Borealis" })).json<ProjectBody>();
      const taken = await app.inject({
        method: "PATCH",
        url: `${PROJECTS}/${other.id}`,
        payload: { name: "Atlas" },
      });
      expect(taken.statusCode).toBe(409);
    });
  });

  describe("DELETE /:id", () => {
    it("deletes with 204 and an empty body, then 404s", async () => {
      const created = (await create({ name: "Atlas" })).json<ProjectBody>();
      const url = `${PROJECTS}/${created.id}`;

      const deleted = await app.inject({ method: "DELETE", url });
      expect(deleted.statusCode).toBe(204);
      expect(deleted.body).toBe("");

      expect((await app.inject({ method: "DELETE", url })).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(404);
    });
  });

  describe("GET (list)", () => {
    interface Page {
      items: ProjectBody[];
      nextCursor: string | null;
    }

    it("pages newest-first with an opaque cursor until exhausted", async () => {
      for (const name of ["a", "b", "c", "d", "e"]) {
        await create({ name });
      }

      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const query: string = cursor === null ? "limit=2" : `limit=2&cursor=${cursor}`;
        const response = await app.inject({ method: "GET", url: `${PROJECTS}?${query}` });
        expect(response.statusCode).toBe(200);
        const page: Page = response.json<Page>();
        seen.push(...page.items.map((item) => item.name));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor !== null && pages < 10);

      expect(pages).toBe(3);
      expect(seen.toSorted()).toEqual(["a", "b", "c", "d", "e"]);
      expect(new Set(seen).size).toBe(5);
    });

    it("uses a default page size and returns null cursor when everything fits", async () => {
      await create({ name: "a" });
      const response = await app.inject({ method: "GET", url: PROJECTS });
      expect(response.json<Page>()).toMatchObject({
        nextCursor: null,
        items: [{ name: "a" }],
      });
    });

    it.each([
      ["limit=0"],
      ["limit=101"],
      ["limit=abc"],
      ["cursor=%20"],
      ["cursor=garbage"],
    ])("rejects %s", async (query) => {
      const response = await app.inject({ method: "GET", url: `${PROJECTS}?${query}` });
      expect(response.statusCode).toBe(400);
    });
  });
});
