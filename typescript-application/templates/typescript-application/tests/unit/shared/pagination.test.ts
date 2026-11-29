import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ValidationError } from "../../../src/errors/app-error";
import { decodeCursor, encodeCursor } from "../../../src/shared/pagination";

const schema = z.object({ createdAt: z.iso.datetime(), id: z.uuid() });
const payload = { createdAt: "2026-01-01T00:00:00.000Z", id: crypto.randomUUID() };

describe("cursor encoding", () => {
  it("round-trips a payload", () => {
    expect(decodeCursor(encodeCursor(payload), schema)).toEqual(payload);
  });

  it("produces URL-safe output", () => {
    expect(encodeCursor(payload)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ["not base64 json", "!!!not-a-cursor!!!"],
    ["valid json, wrong shape", encodeCursor({ createdAt: 5 })],
    [
      "valid json, hostile values",
      encodeCursor({ createdAt: "now()", id: "1; drop table" }),
    ],
    ["empty payload", encodeCursor(null)],
  ])("rejects %s", (_label, token) => {
    expect(() => decodeCursor(token, schema)).toThrow(ValidationError);
  });

  it("reports the failure against the cursor parameter", () => {
    try {
      decodeCursor("garbage", schema);
      expect.unreachable("decodeCursor should have thrown");
    } catch (error) {
      expect((error as ValidationError).details).toEqual([
        { path: "query.cursor", message: "Invalid cursor." },
      ]);
    }
  });
});
