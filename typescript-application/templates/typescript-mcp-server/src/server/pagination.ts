import { DomainError } from "../domain/errors";

/**
 * Cursors are opaque to clients: they must pass back exactly what a previous page
 * returned. Today the payload is an offset; keeping it opaque lets a future
 * database-backed repository switch to keyset pagination without a protocol change.
 */
export function encodeCursor(offset: number): string {
  return Buffer.from(String(offset), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  const decoded = Buffer.from(cursor, "base64url").toString("utf8");
  if (!/^\d{1,9}$/.test(decoded)) throw new DomainError("INVALID", "Invalid cursor.");
  return Number(decoded);
}
