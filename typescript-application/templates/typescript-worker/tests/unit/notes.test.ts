import { describe, expect, it } from "vitest";

import type { Note, NotePage } from "../../src/modules/notes/schemas";
import { authorised, jsonPost, makeApp, makeEnv } from "./helpers";

interface ErrorEnvelope {
  error: { code: string; message: string; requestId: string; details?: unknown };
}

const env = makeEnv();

async function createNote(app: ReturnType<typeof makeApp>["app"], title: string): Promise<Note> {
  const response = await app.request(
    "/v1/notes",
    jsonPost({ title, body: "x" }, authorised()),
    env,
  );
  expect(response.status).toBe(201);
  return await response.json<Note>();
}

describe("POST /v1/notes", () => {
  it("creates a note and returns 201 with a Location header", async () => {
    const { app } = makeApp();
    const response = await app.request(
      "/v1/notes",
      jsonPost({ title: "  Groceries  ", body: "milk" }, authorised()),
      env,
    );
    const note = await response.json<Note>();

    expect(response.status).toBe(201);
    expect(response.headers.get("location")).toBe(`/v1/notes/${note.id}`);
    expect(note).toMatchObject({ title: "Groceries", body: "milk" });
    expect(Number.isNaN(Date.parse(note.createdAt))).toBe(false);
  });

  it("defaults the body to an empty string", async () => {
    const { app } = makeApp();
    const note = await (
      await app.request("/v1/notes", jsonPost({ title: "Just a title" }, authorised()), env)
    ).json<Note>();
    expect(note.body).toBe("");
  });

  it("requires a bearer token", async () => {
    const { app } = makeApp();
    const response = await app.request("/v1/notes", jsonPost({ title: "x" }), env);
    const body = await response.json<ErrorEnvelope>();

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(body.error.code).toBe("unauthorized");
  });

  it("rejects a wrong token, a wrong scheme and a token of a different length", async () => {
    const { app } = makeApp();
    for (const authorization of [
      "Bearer wrong-token-0123456789",
      "Basic dGVzdDp0ZXN0",
      "Bearer x",
      "Bearer",
    ]) {
      const response = await app.request(
        "/v1/notes",
        jsonPost({ title: "x" }, { authorization }),
        env,
      );
      expect(response.status, authorization).toBe(401);
    }
  });

  it("fails closed with 500 when the server has no usable token configured", async () => {
    const { app } = makeApp();
    const response = await app.request(
      "/v1/notes",
      jsonPost({ title: "x" }, authorised()),
      makeEnv({ API_TOKEN: "short" }),
    );
    expect(response.status).toBe(500);
  });

  it("reports which field is invalid", async () => {
    const { app } = makeApp();
    const response = await app.request("/v1/notes", jsonPost({ title: "" }, authorised()), env);
    const body = await response.json<ErrorEnvelope>();

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("validation_error");
    expect(body.error.details).toEqual([expect.objectContaining({ path: "title" })]);
  });

  it("rejects unknown properties rather than silently dropping them", async () => {
    const { app } = makeApp();
    const response = await app.request(
      "/v1/notes",
      jsonPost({ title: "ok", isAdmin: true }, authorised()),
      env,
    );
    expect(response.status).toBe(400);
  });

  it("rejects malformed JSON with a typed 400", async () => {
    const { app } = makeApp();
    const response = await app.request("/v1/notes", jsonPost("{not json", authorised()), env);
    const body = await response.json<ErrorEnvelope>();
    expect(response.status).toBe(400);
    expect(body.error.code).toBe("validation_error");
  });

  it("rejects an oversized body before parsing it", async () => {
    const { app } = makeApp();
    const huge = JSON.stringify({ title: "x", body: "y".repeat(20 * 1024) });
    const response = await app.request(
      "/v1/notes",
      {
        method: "POST",
        headers: authorised({
          "content-type": "application/json",
          "content-length": String(huge.length),
        }),
        body: huge,
      },
      env,
    );
    const body = await response.json<ErrorEnvelope>();
    expect(response.status).toBe(413);
    expect(body.error.code).toBe("payload_too_large");
  });

  it("rejects a title over the limit", async () => {
    const { app } = makeApp();
    const response = await app.request(
      "/v1/notes",
      jsonPost({ title: "t".repeat(121) }, authorised()),
      env,
    );
    expect(response.status).toBe(400);
  });
});

describe("GET /v1/notes/:id", () => {
  it("returns a stored note", async () => {
    const { app } = makeApp();
    const created = await createNote(app, "Findable");
    const response = await app.request(`/v1/notes/${created.id}`, {}, env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(created);
  });

  it("is public: reading needs no token", async () => {
    const { app } = makeApp();
    const created = await createNote(app, "Public read");
    const response = await app.request(`/v1/notes/${created.id}`, { headers: {} }, env);
    expect(response.status).toBe(200);
  });

  it("returns 404 for an unknown id", async () => {
    const { app } = makeApp();
    const response = await app.request("/v1/notes/3f9d8a62-6d0e-4a52-9c1a-0d6d2b6a4b11", {}, env);
    const body = await response.json<ErrorEnvelope>();
    expect(response.status).toBe(404);
    expect(body.error.code).toBe("not_found");
  });

  it("returns 400 for an id that is not a UUID", async () => {
    const { app } = makeApp();
    const response = await app.request("/v1/notes/not-a-uuid", {}, env);
    expect(response.status).toBe(400);
  });
});

describe("DELETE /v1/notes/:id", () => {
  it("deletes with a token and then 404s", async () => {
    const { app } = makeApp();
    const created = await createNote(app, "Doomed");
    const first = await app.request(
      `/v1/notes/${created.id}`,
      { method: "DELETE", headers: authorised() },
      env,
    );
    const second = await app.request(
      `/v1/notes/${created.id}`,
      { method: "DELETE", headers: authorised() },
      env,
    );

    expect(first.status).toBe(204);
    expect(await first.text()).toBe("");
    expect(second.status).toBe(404);
  });

  it("requires a token", async () => {
    const { app } = makeApp();
    const created = await createNote(app, "Protected");
    const response = await app.request(`/v1/notes/${created.id}`, { method: "DELETE" }, env);
    expect(response.status).toBe(401);
    expect((await app.request(`/v1/notes/${created.id}`, {}, env)).status).toBe(200);
  });
});

describe("GET /v1/notes (pagination)", () => {
  it("returns an empty page with no cursor", async () => {
    const { app } = makeApp();
    const page = await (await app.request("/v1/notes", {}, env)).json<NotePage>();
    expect(page).toEqual({ items: [], nextCursor: null });
  });

  it("pages through every note exactly once, in creation order", async () => {
    const { app } = makeApp();
    for (const title of ["a", "b", "c", "d", "e"]) {
      await createNote(app, title);
    }

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query: string = cursor === null ? "?limit=2" : `?limit=2&cursor=${cursor}`;
      const page = await (await app.request(`/v1/notes${query}`, {}, env)).json<NotePage>();
      seen.push(...page.items.map((note) => note.title));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor !== null && pages < 10);

    expect(seen).toEqual(["a", "b", "c", "d", "e"]);
    expect(pages).toBe(3);
  });

  it("uses the default page size when limit is omitted", async () => {
    const { app } = makeApp();
    for (let index = 0; index < 22; index += 1) {
      await createNote(app, `n${String(index)}`);
    }
    const page = await (await app.request("/v1/notes", {}, env)).json<NotePage>();
    expect(page.items).toHaveLength(20);
    expect(page.nextCursor).not.toBeNull();
  });

  it.each(["0", "51", "abc", "1.5", "-1"])("rejects limit=%s", async (limit) => {
    const { app } = makeApp();
    const response = await app.request(`/v1/notes?limit=${limit}`, {}, env);
    expect(response.status).toBe(400);
  });

  it("rejects a cursor the store does not know", async () => {
    const { app } = makeApp();
    const response = await app.request("/v1/notes?cursor=forged", {}, env);
    const body = await response.json<ErrorEnvelope>();
    expect(response.status).toBe(400);
    expect(body.error.details).toEqual([{ path: "cursor", message: "Unknown cursor." }]);
  });
});
