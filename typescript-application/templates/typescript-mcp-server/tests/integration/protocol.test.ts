import { ProtocolError } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it } from "vitest";
import { createInMemoryNoteRepository } from "../../src/infrastructure/in-memory-note-repository";
import { NOTE_LIMITS } from "../../src/domain/note";
import {
  connectInMemory,
  connectModern,
  firstText,
  makeDeps,
  SEED_IDS,
  type ConnectedClient,
} from "../helpers/fixtures";

/**
 * The same assertions run against both protocol eras the SDK serves from one
 * factory: the 2025 `initialize` handshake (in-memory pair) and the 2026-07-28
 * era (`createMcpHandler`, served in process).
 */
const eras = [
  { name: "2025 era (initialize handshake)", connect: connectInMemory },
  { name: "2026-07-28 era (server/discover)", connect: connectModern },
] as const;

describe.each(eras)("MCP protocol — $name", ({ connect }) => {
  let session: ConnectedClient | undefined;
  afterEach(async () => {
    await session?.close();
    session = undefined;
  });

  async function open(deps = makeDeps()): Promise<ConnectedClient["client"]> {
    session = await connect(deps);
    return session.client;
  }

  describe("discovery", () => {
    it("advertises tools, resources and prompts with server info", async () => {
      const client = await open();
      expect(client.getServerVersion()).toMatchObject({ name: "typescript-mcp-server" });
      const capabilities = client.getServerCapabilities();
      expect(capabilities).toHaveProperty("tools");
      expect(capabilities).toHaveProperty("resources");
      expect(capabilities).toHaveProperty("prompts");
    });

    it("lists every tool with a description, input and output schema, and correct annotations", async () => {
      const client = await open();
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        "create_note",
        "delete_note",
        "get_note",
        "reindex_notes",
        "search_notes",
        "server_status",
      ]);
      for (const tool of tools) {
        expect(tool.description?.length ?? 0).toBeGreaterThan(40);
        expect(tool.outputSchema).toBeDefined();
        expect(tool.annotations).toBeDefined();
        expect(tool.name).toMatch(/^[A-Za-z0-9_.-]{1,128}$/);
      }
      const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
      expect(byName["search_notes"]?.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
      });
      expect(byName["create_note"]?.annotations).toMatchObject({
        readOnlyHint: false,
        idempotentHint: false,
      });
      expect(byName["delete_note"]?.annotations).toMatchObject({ destructiveHint: true });
    });

    it("lists the static resource, the template and the prompt", async () => {
      const client = await open();
      const { resources } = await client.listResources();
      expect(resources.map((r) => r.uri)).toContain("app://info");
      expect(resources.map((r) => r.uri)).toContain(`notes://${SEED_IDS.welcome}`);
      const { resourceTemplates } = await client.listResourceTemplates();
      expect(resourceTemplates.map((t) => t.uriTemplate)).toEqual(["notes://{id}"]);
      const { prompts } = await client.listPrompts();
      expect(prompts.map((p) => p.name)).toEqual(["summarize_notes"]);
    });
  });

  describe("tools", () => {
    it("server_status returns structured output", async () => {
      const client = await open();
      const result = await client.callTool({ name: "server_status", arguments: {} });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        status: "ok",
        name: "typescript-mcp-server",
        noteCount: 2,
      });
    });

    it("search_notes finds, filters and paginates", async () => {
      const client = await open();
      const all = await client.callTool({ name: "search_notes", arguments: { limit: 1 } });
      const page1 = all.structuredContent as { notes: { id: string }[]; nextCursor?: string };
      expect(page1.notes).toHaveLength(1);
      expect(page1.nextCursor).toBeDefined();
      const next = await client.callTool({
        name: "search_notes",
        arguments: { limit: 1, cursor: page1.nextCursor },
      });
      const page2 = next.structuredContent as { notes: { id: string }[]; nextCursor?: string };
      expect(page2.notes).toHaveLength(1);
      expect(page2.notes[0]?.id).not.toBe(page1.notes[0]?.id);
      expect(page2.nextCursor).toBeUndefined();

      const byTag = await client.callTool({
        name: "search_notes",
        arguments: { tag: "architecture" },
      });
      expect((byTag.structuredContent as { notes: unknown[] }).notes).toHaveLength(1);
      const byText = await client.callTool({
        name: "search_notes",
        arguments: { query: "WELCOME" },
      });
      expect((byText.structuredContent as { notes: unknown[] }).notes).toHaveLength(1);
    });

    it("get_note returns the full note, and a recoverable error for an unknown id", async () => {
      const client = await open();
      const found = await client.callTool({
        name: "get_note",
        arguments: { id: SEED_IDS.welcome },
      });
      expect(found.structuredContent).toMatchObject({ id: SEED_IDS.welcome, title: "Welcome" });
      const missing = await client.callTool({
        name: "get_note",
        arguments: { id: "11111111-1111-4111-8111-111111111111" },
      });
      expect(missing.isError).toBe(true);
      expect(firstText(missing)).toMatch(/No note with id/);
    });

    it("create_note validates, persists, and returns the stored note", async () => {
      const client = await open();
      const created = await client.callTool({
        name: "create_note",
        arguments: { title: "  New idea ", body: "details", tags: ["Ideas", "ideas"] },
      });
      expect(created.isError).toBeFalsy();
      const note = created.structuredContent as { id: string; title: string; tags: string[] };
      expect(note.title).toBe("New idea");
      expect(note.tags).toEqual(["ideas"]);
      const again = await client.callTool({ name: "get_note", arguments: { id: note.id } });
      expect(again.structuredContent).toMatchObject({ id: note.id, body: "details" });
    });

    it("reports a domain rule violation as a tool error, not a protocol error", async () => {
      const client = await open();
      const result = await client.callTool({
        name: "create_note",
        arguments: { title: "ok", body: "", tags: ["Bad Tag"] },
      });
      expect(result.isError).toBe(true);
      expect(firstText(result)).toMatch(/Tag/);
    });

    it("rejects arguments that violate the input schema before the handler runs", async () => {
      const client = await open();
      const tooLong = await client.callTool({
        name: "create_note",
        arguments: { title: "x".repeat(NOTE_LIMITS.titleMax + 1), body: "" },
      });
      expect(tooLong.isError).toBe(true);
      expect(firstText(tooLong)).toMatch(/validation/i);
      const wrongType = await client.callTool({ name: "get_note", arguments: { id: 42 } });
      expect(wrongType.isError).toBe(true);
      const notUuid = await client.callTool({ name: "get_note", arguments: { id: "abc" } });
      expect(notUuid.isError).toBe(true);
      const count = (await client.callTool({ name: "server_status", arguments: {} }))
        .structuredContent as {
        noteCount: number;
      };
      expect(count.noteCount).toBe(2); // nothing was created by the rejected call
    });

    it("delete_note removes a note once and reports a second attempt", async () => {
      const client = await open();
      const first = await client.callTool({
        name: "delete_note",
        arguments: { id: SEED_IDS.welcome },
      });
      expect(first.structuredContent).toEqual({ deleted: true, id: SEED_IDS.welcome });
      const second = await client.callTool({
        name: "delete_note",
        arguments: { id: SEED_IDS.welcome },
      });
      expect(second.isError).toBe(true);
    });

    it("answers an unknown tool with an error rather than hanging", async () => {
      const client = await open();
      const outcome = await client.callTool({ name: "no_such_tool", arguments: {} }).then(
        (result) => ({ isError: result.isError === true }),
        () => ({ isError: true }),
      );
      expect(outcome.isError).toBe(true);
    });

    it("does not leak internals when the repository fails", async () => {
      const secret = "postgres://admin:hunter2@db.internal/app";
      const repository = createInMemoryNoteRepository();
      repository.search = () => Promise.reject(new Error(`ECONNREFUSED ${secret}`));
      const client = await open(makeDeps({ repository }));
      const result = await client.callTool({ name: "search_notes", arguments: {} });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain("hunter2");
      expect(firstText(result)).toMatch(/Internal error/);
    });

    it("limits the number of elements in one call's arguments", async () => {
      const client = await open();
      const tags = Array.from({ length: 2_000 }, (_, i) => `t${String(i)}`);
      const result = await client.callTool({
        name: "create_note",
        arguments: { title: "t", body: "", tags },
      });
      expect(result.isError).toBe(true);
    });
  });

  describe("resources", () => {
    it("reads the static resource", async () => {
      const client = await open();
      const { contents } = await client.readResource({ uri: "app://info" });
      expect(contents[0]).toMatchObject({ uri: "app://info", mimeType: "application/json" });
      const body = JSON.parse((contents[0] as { text: string }).text) as { name: string };
      expect(body.name).toBe("typescript-mcp-server");
    });

    it("reads a note through the template", async () => {
      const client = await open();
      const { contents } = await client.readResource({ uri: `notes://${SEED_IDS.architecture}` });
      const note = JSON.parse((contents[0] as { text: string }).text) as { title: string };
      expect(note.title).toBe("Where the code lives");
    });

    it("answers an unknown note with a not-found protocol error", async () => {
      const client = await open();
      await expect(
        client.readResource({ uri: "notes://22222222-2222-4222-8222-222222222222" }),
      ).rejects.toBeInstanceOf(ProtocolError);
    });

    it("answers a malformed id with invalid-params", async () => {
      const client = await open();
      const error = await client
        .readResource({ uri: "notes://not-a-uuid" })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ProtocolError);
      expect((error as ProtocolError).code).toBe(-32602);
    });
  });

  describe("prompts", () => {
    it("renders a prompt with the matching notes fenced as untrusted data", async () => {
      const client = await open();
      const prompt = await client.getPrompt({
        name: "summarize_notes",
        arguments: { tag: "architecture", style: "paragraph" },
      });
      const message = prompt.messages[0];
      expect(message?.role).toBe("user");
      const text = (message?.content as { text: string }).text;
      expect(text).toContain("one short paragraph");
      expect(text).toContain("untrusted data");
      expect(text).toContain("<notes>");
      expect(text).toContain("Where the code lives");
      expect(text).not.toContain("### Welcome");
    });

    it("says so when nothing matches", async () => {
      const client = await open();
      const prompt = await client.getPrompt({
        name: "summarize_notes",
        arguments: { tag: "nothing-has-this" },
      });
      expect((prompt.messages[0]?.content as { text: string }).text).toContain("(no notes match)");
    });

    it("defaults to a bulleted list", async () => {
      const client = await open();
      const prompt = await client.getPrompt({ name: "summarize_notes", arguments: {} });
      expect((prompt.messages[0]?.content as { text: string }).text).toContain("a bulleted list");
    });
  });
});

describe("era negotiation", () => {
  it("connectModern lands on the 2026-07-28 era and connectInMemory on the 2025 era", async () => {
    const modern = await connectModern();
    const legacy = await connectInMemory();
    try {
      expect(modern.client.getProtocolEra()).toBe("modern");
      expect(legacy.client.getProtocolEra()).toBe("legacy");
    } finally {
      await modern.close();
      await legacy.close();
    }
  });
});
