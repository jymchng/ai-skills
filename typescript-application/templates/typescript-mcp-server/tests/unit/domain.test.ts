import { describe, expect, it } from "vitest";
import { DomainError, InvalidNoteError, NoteNotFoundError } from "../../src/domain/errors";
import { NOTE_LIMITS, normaliseNewNote } from "../../src/domain/note";

describe("normaliseNewNote", () => {
  it("trims the title and lowercases and de-duplicates tags", () => {
    expect(
      normaliseNewNote({ title: "  Plan  ", body: "b", tags: ["Alpha", "alpha", " beta "] }),
    ).toEqual({
      title: "Plan",
      body: "b",
      tags: ["alpha", "beta"],
    });
  });

  it("rejects an empty or whitespace-only title", () => {
    expect(() => normaliseNewNote({ title: "   ", body: "", tags: [] })).toThrow(InvalidNoteError);
  });

  it("rejects a title over the limit", () => {
    const title = "x".repeat(NOTE_LIMITS.titleMax + 1);
    expect(() => normaliseNewNote({ title, body: "", tags: [] })).toThrow(/Titles are limited/);
  });

  it("accepts a title exactly at the limit", () => {
    const title = "x".repeat(NOTE_LIMITS.titleMax);
    expect(normaliseNewNote({ title, body: "", tags: [] }).title).toHaveLength(
      NOTE_LIMITS.titleMax,
    );
  });

  it("rejects an oversized body", () => {
    const body = "x".repeat(NOTE_LIMITS.bodyMax + 1);
    expect(() => normaliseNewNote({ title: "t", body, tags: [] })).toThrow(/Bodies are limited/);
  });

  it("rejects too many tags", () => {
    const tags = Array.from({ length: NOTE_LIMITS.tagsMax + 1 }, (_, i) => `t${String(i)}`);
    expect(() => normaliseNewNote({ title: "t", body: "", tags })).toThrow(/at most/);
  });

  it.each(["has space", "-leading", "UPPER_snake", "emoji-😀", "a/b", "../x"])(
    "rejects the invalid tag %j",
    (tag) => {
      expect(() => normaliseNewNote({ title: "t", body: "", tags: [tag] })).toThrow(/Tag/);
    },
  );

  it("rejects a tag over the length limit", () => {
    const tag = "a".repeat(NOTE_LIMITS.tagMax + 1);
    expect(() => normaliseNewNote({ title: "t", body: "", tags: [tag] })).toThrow(/Tag/);
  });
});

describe("domain errors", () => {
  it("carries a stable code and a caller-safe message", () => {
    const missing = new NoteNotFoundError("abc");
    expect(missing).toBeInstanceOf(DomainError);
    expect(missing.code).toBe("NOT_FOUND");
    expect(missing.name).toBe("NoteNotFoundError");
    expect(missing.message).toBe('No note with id "abc".');
    expect(new InvalidNoteError("nope").code).toBe("INVALID");
  });
});
