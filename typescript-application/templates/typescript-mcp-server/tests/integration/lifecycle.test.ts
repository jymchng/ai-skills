import { afterEach, describe, expect, it } from "vitest";
import { createNoteService, type ReindexResult } from "../../src/application/note-service";
import { createInMemoryNoteRepository } from "../../src/infrastructure/in-memory-note-repository";
import { connectInMemory, makeDeps, type ConnectedClient } from "../helpers/fixtures";

let session: ConnectedClient | undefined;
afterEach(async () => {
  await session?.close();
  session = undefined;
});

/** Deps whose reindex outcome is observable from the test. */
function observableDeps() {
  const results: ReindexResult[] = [];
  const base = makeDeps();
  const repository = createInMemoryNoteRepository();
  const real = createNoteService({ repository });
  const deps = {
    ...base,
    noteService: {
      ...real,
      async reindex(options: Parameters<typeof real.reindex>[0]) {
        const result = await real.reindex(options);
        results.push(result);
        return result;
      },
    },
  };
  return {
    deps,
    results,
    seed: () =>
      Promise.all(["a", "b", "c"].map((title) => real.create({ title, body: "", tags: [] }))),
  };
}

async function waitFor<T>(read: () => T | undefined, timeoutMs = 3_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error("timed out waiting for the server");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("progress and cancellation", () => {
  it("streams one progress notification per note when the client asks for them", async () => {
    const { deps, seed } = observableDeps();
    await seed();
    session = await connectInMemory(deps);
    const updates: { progress: number; total?: number | undefined }[] = [];
    const result = await session.client.callTool(
      { name: "reindex_notes", arguments: { delayMs: 0 } },
      { onprogress: (update) => updates.push({ progress: update.progress, total: update.total }) },
    );
    expect(result.structuredContent).toEqual({ indexed: 3, total: 3, cancelled: false });
    expect(updates).toEqual([
      { progress: 1, total: 3 },
      { progress: 2, total: 3 },
      { progress: 3, total: 3 },
    ]);
  });

  it("sends no progress when the client did not ask", async () => {
    const { deps, seed } = observableDeps();
    await seed();
    session = await connectInMemory(deps);
    const result = await session.client.callTool({ name: "reindex_notes", arguments: {} });
    expect(result.structuredContent).toMatchObject({ indexed: 3, cancelled: false });
  });

  it("stops server-side work when the client cancels the request", async () => {
    const { deps, results, seed } = observableDeps();
    await seed();
    session = await connectInMemory(deps);
    const controller = new AbortController();
    const call = session.client.callTool(
      { name: "reindex_notes", arguments: { delayMs: 1_000 } },
      { signal: controller.signal },
    );
    setTimeout(() => {
      controller.abort("the user pressed stop");
    }, 50);
    await expect(call).rejects.toBeDefined();
    // The handler observed the abort and returned long before 3 x 1 s elapsed.
    const outcome = await waitFor(() => results[0]);
    expect(outcome.cancelled).toBe(true);
    expect(outcome.indexed).toBeLessThan(3);
  });
});
