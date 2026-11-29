import { describe, expect, it } from "vitest";
import { DomainError } from "../../src/domain/errors";
import { decodeCursor, encodeCursor } from "../../src/server/pagination";

describe("cursors", () => {
  it("round-trips an offset and is not the raw number", () => {
    expect(encodeCursor(40)).not.toBe("40");
    expect(decodeCursor(encodeCursor(40))).toBe(40);
  });

  it("starts at zero when absent", () => {
    expect(decodeCursor(undefined)).toBe(0);
  });

  it.each([
    "",
    "!!!",
    Buffer.from("-1").toString("base64url"),
    Buffer.from("1e9").toString("base64url"),
    Buffer.from("1234567890").toString("base64url"),
    "bm90LWEtbnVtYmVy",
  ])("rejects the forged cursor %j", (cursor) => {
    expect(() => decodeCursor(cursor)).toThrow(DomainError);
  });
});
