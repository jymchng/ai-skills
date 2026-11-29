import { describe, expect, it } from "vitest";

import { isUniqueViolation } from "../../../src/infrastructure/database/errors";

const uniqueViolation = { code: "23505", constraint_name: "projects_name_unique" };

describe("isUniqueViolation", () => {
  it("recognises a PostgreSQL unique violation", () => {
    expect(isUniqueViolation(uniqueViolation)).toBe(true);
  });

  it("finds the violation inside a wrapped error's cause chain", () => {
    const wrapped = new Error("Failed query", { cause: uniqueViolation });
    expect(isUniqueViolation(wrapped)).toBe(true);
  });

  it("matches a specific constraint only when asked to", () => {
    expect(isUniqueViolation(uniqueViolation, "projects_name_unique")).toBe(true);
    expect(isUniqueViolation(uniqueViolation, "some_other_index")).toBe(false);
  });

  it.each([
    ["a different SQLSTATE", { code: "23503" }],
    ["a plain Error", new Error("boom")],
    ["null", null],
    ["a string", "23505"],
    ["undefined", undefined],
  ])("ignores %s", (_label, value) => {
    expect(isUniqueViolation(value)).toBe(false);
  });

  it("stops walking a cyclic or very deep cause chain", () => {
    const cyclic: { cause?: unknown } = {};
    cyclic.cause = cyclic;
    expect(isUniqueViolation(cyclic)).toBe(false);
  });
});
