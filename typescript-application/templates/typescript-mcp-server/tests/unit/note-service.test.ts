import { describe, expect, it, vi } from "vitest";
import { createNoteService } from "../../src/application/note-service";
import { NoteNotFoundError } from "../../src/domain/errors";
import { createInMemoryNoteRepository } from "../../src/infrastructure/in-memory-note-repository";

function makeService() {
  let tick = 0;
  let counter = 0;
  const repository = createInMemoryNoteRepository();
  const service = createNoteService({
    repository,
    // Each call advances one second so ordering is deterministic.
    clock: { now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)) },
    generateId: () => `id-${String(++counter).padStart(3, "0")}`,
  });
  return { service, repository };
}

describe("NoteService", () => {
  it("creates a note with generated id and timestamps", async () => {
    const { service } = makeService();
    const note = await service.create({ title: " Hello ", body: "world", tags: ["A"] });
    expect(note).toMatchObject({ id: "id-001", title: "Hello", body: "world", tags: ["a"] });
    expect(note.createdAt).toEqual(note.updatedAt);
    expect(await service.get("id-001")).toEqual(note);
  });

  it("fails with NOT_FOUND for unknown ids on get and remove", async () => {
    const { service } = makeService();
    await expect(service.get("missing")).rejects.toBeInstanceOf(NoteNotFoundError);
    await expect(service.remove("missing")).rejects.toBeInstanceOf(NoteNotFoundError);
  });

  it("removes a note exactly once", async () => {
    const { service } = makeService();
    const { id } = await service.create({ title: "t", body: "", tags: [] });
    await service.remove(id);
    await expect(service.get(id)).rejects.toBeInstanceOf(NoteNotFoundError);
    await expect(service.remove(id)).rejects.toBeInstanceOf(NoteNotFoundError);
  });

  it("searches newest first and paginates deterministically", async () => {
    const { service } = makeService();
    for (const title of ["one", "two", "three", "four", "five"]) {
      await service.create({ title, body: "", tags: [] });
    }
    const first = await service.search({ limit: 2 });
    expect(first.items.map((n) => n.title)).toEqual(["five", "four"]);
    expect(first.nextOffset).toBe(2);
    const second = await service.search({ limit: 2, offset: first.nextOffset ?? 0 });
    expect(second.items.map((n) => n.title)).toEqual(["three", "two"]);
    const last = await service.search({ limit: 2, offset: second.nextOffset ?? 0 });
    expect(last.items.map((n) => n.title)).toEqual(["one"]);
    expect(last.nextOffset).toBeUndefined();
  });

  it("filters by text (title or body, case-insensitive) and by tag", async () => {
    const { service } = makeService();
    await service.create({ title: "Alpha", body: "red", tags: ["x"] });
    await service.create({ title: "Beta", body: "ALPHA inside", tags: ["y"] });
    await service.create({ title: "Gamma", body: "none", tags: ["x", "y"] });
    expect((await service.search({ text: "alpha" })).items.map((n) => n.title).sort()).toEqual([
      "Alpha",
      "Beta",
    ]);
    expect((await service.search({ tag: "x" })).items.map((n) => n.title).sort()).toEqual([
      "Alpha",
      "Gamma",
    ]);
    expect((await service.search({ text: "alpha", tag: "y" })).items.map((n) => n.title)).toEqual([
      "Beta",
    ]);
  });

  it("caps the page size at the domain maximum", async () => {
    const { service } = makeService();
    for (let i = 0; i < 60; i += 1)
      await service.create({ title: `n${String(i)}`, body: "", tags: [] });
    expect((await service.search({ limit: 5000 })).items).toHaveLength(50);
  });

  it("counts notes", async () => {
    const { service } = makeService();
    expect(await service.count()).toBe(0);
    await service.create({ title: "t", body: "", tags: [] });
    expect(await service.count()).toBe(1);
  });

  describe("reindex", () => {
    it("reports progress for every note", async () => {
      const { service } = makeService();
      for (const title of ["a", "b", "c"]) await service.create({ title, body: "", tags: [] });
      const onProgress = vi.fn();
      const result = await service.reindex({ delayMs: 0, onProgress });
      expect(result).toEqual({ indexed: 3, total: 3, cancelled: false });
      expect(onProgress.mock.calls).toEqual([
        [1, 3],
        [2, 3],
        [3, 3],
      ]);
    });

    it("stops promptly when the signal aborts mid-run", async () => {
      const { service } = makeService();
      for (const title of ["a", "b", "c", "d"]) await service.create({ title, body: "", tags: [] });
      const controller = new AbortController();
      const result = await service.reindex({
        delayMs: 0,
        signal: controller.signal,
        onProgress: (done) => {
          if (done === 2) controller.abort();
        },
      });
      expect(result).toEqual({ indexed: 2, total: 4, cancelled: true });
    });

    it("returns immediately when already aborted", async () => {
      const { service } = makeService();
      await service.create({ title: "a", body: "", tags: [] });
      const result = await service.reindex({ delayMs: 50, signal: AbortSignal.abort() });
      expect(result).toEqual({ indexed: 0, total: 1, cancelled: true });
    });

    it("wakes from its delay as soon as the signal aborts", async () => {
      const { service } = makeService();
      await service.create({ title: "a", body: "", tags: [] });
      const controller = new AbortController();
      const started = Date.now();
      const pending = service.reindex({ delayMs: 5_000, signal: controller.signal });
      setTimeout(() => {
        controller.abort();
      }, 20);
      const result = await pending;
      expect(result.cancelled).toBe(true);
      expect(Date.now() - started).toBeLessThan(2_000);
    });

    it("honours a real delay between notes", async () => {
      const { service } = makeService();
      await service.create({ title: "a", body: "", tags: [] });
      const started = Date.now();
      await service.reindex({ delayMs: 30 });
      expect(Date.now() - started).toBeGreaterThanOrEqual(25);
    });
  });
});
