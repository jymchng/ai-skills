import type { z } from "zod";

import { ValidationError } from "../errors/app-error";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/**
 * Cursors are opaque to clients: base64url-encoded JSON. Clients must pass them back
 * unchanged, which leaves the server free to change what is inside.
 *
 * They are NOT signed, so a cursor is user input. `decodeCursor` validates the decoded
 * value against a schema and rejects anything else; never trust its contents unparsed.
 */
export function encodeCursor(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor<T>(token: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    throw invalidCursor();
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw invalidCursor();
  }
  return parsed.data;
}

function invalidCursor(): ValidationError {
  return new ValidationError("The pagination cursor is invalid.", {
    details: [{ path: "query.cursor", message: "Invalid cursor." }],
  });
}
