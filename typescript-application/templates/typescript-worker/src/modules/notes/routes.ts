import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import { requireApiToken } from "../../lib/auth";
import { AppError } from "../../lib/errors";
import type { AppEnv } from "../../lib/types";
import { validate } from "../../lib/validate";
import { CreateNoteSchema, ListNotesQuerySchema, NoteIdParamSchema } from "./schemas";
import { InvalidCursorError, type NoteStore } from "./store";

const MAX_BODY_BYTES = 16 * 1024;

function notFound(id: string): AppError {
  return new AppError("not_found", 404, "Note not found.", { details: { id } });
}

export function createNotesRoutes(store: NoteStore): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.get("/", validate("query", ListNotesQuerySchema), async (c) => {
    const { limit, cursor } = c.req.valid("query");
    try {
      return c.json(await store.list({ limit, after: cursor }));
    } catch (error) {
      if (error instanceof InvalidCursorError) {
        throw new AppError("validation_error", 400, "The cursor is not valid.", {
          details: [{ path: "cursor", message: "Unknown cursor." }],
        });
      }
      throw error;
    }
  });

  routes.get("/:id", validate("param", NoteIdParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    const note = await store.get(id);
    if (!note) {
      throw notFound(id);
    }
    return c.json(note);
  });

  routes.post(
    "/",
    requireApiToken,
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: () => {
        throw new AppError("payload_too_large", 413, "The request body is too large.");
      },
    }),
    validate("json", CreateNoteSchema),
    async (c) => {
      const note = await store.create(c.req.valid("json"));
      return c.json(note, 201, { location: `/v1/notes/${note.id}` });
    },
  );

  routes.delete("/:id", requireApiToken, validate("param", NoteIdParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    if (!(await store.delete(id))) {
      throw notFound(id);
    }
    return c.body(null, 204);
  });

  return routes;
}
