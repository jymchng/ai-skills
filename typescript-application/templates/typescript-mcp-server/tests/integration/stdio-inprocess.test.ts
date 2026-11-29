import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { runStdio } from "../../src/bootstrap/run-stdio";

/** A stand-in for `process` whose three stdio streams the test owns. */
function harness() {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const handlers = new Map<string, () => void>();
  const out: string[] = [];
  const err: string[] = [];
  let outBuffer = "";
  stdout.on("data", (chunk: Buffer) => {
    outBuffer += chunk.toString("utf8");
    const parts = outBuffer.split("\n");
    outBuffer = parts.pop() ?? "";
    out.push(...parts.filter((line) => line.length > 0));
  });
  stderr.on("data", (chunk: Buffer) => err.push(chunk.toString("utf8")));
  const exit = vi.fn();
  return {
    proc: {
      stdin,
      stdout,
      stderr,
      once: (event: "SIGINT" | "SIGTERM", fn: () => void) => handlers.set(event, fn),
      exit,
    },
    send: (message: object) => stdin.write(`${JSON.stringify(message)}\n`),
    handlers,
    out,
    err,
    exit,
  };
}

const initialize = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "t", version: "1" },
  },
};

describe("stdio transport (in process)", () => {
  it("answers protocol messages on stdout and keeps diagnostics on stderr", async () => {
    const h = harness();
    const handle = runStdio({ LOG_LEVEL: "info" }, h.proc);
    expect(handle).toBeDefined();

    h.send(initialize);
    h.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    h.send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    await vi.waitFor(() => {
      expect(h.out.length).toBeGreaterThanOrEqual(2);
    });

    // stdout is the protocol channel: every line is a JSON-RPC message, nothing else.
    for (const line of h.out) {
      const message = JSON.parse(line) as { jsonrpc: string };
      expect(message.jsonrpc).toBe("2.0");
    }
    const tools = JSON.parse(h.out[1] ?? "{}") as {
      id: number;
      result: { tools: { name: string }[] };
    };
    expect(tools.id).toBe(2);
    expect(tools.result.tools.map((t) => t.name)).toContain("search_notes");

    // The startup log line went to stderr and is structured JSON.
    const logged = h.err.join("");
    expect(logged).toContain("mcp stdio server started");
    expect(h.out.join("\n")).not.toContain("mcp stdio server started");

    await handle?.close();
  });

  it("calls a tool end to end", async () => {
    const h = harness();
    const handle = runStdio({ LOG_LEVEL: "silent" }, h.proc);
    h.send(initialize);
    h.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    h.send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "server_status", arguments: {} },
    });
    await vi.waitFor(() => {
      expect(h.out.length).toBeGreaterThanOrEqual(2);
    });
    const reply = JSON.parse(h.out[1] ?? "{}") as {
      result: { structuredContent: { status: string } };
    };
    expect(reply.result.structuredContent.status).toBe("ok");
    await handle?.close();
  });

  it("shuts the connection down and exits 0 on SIGTERM and on SIGINT", async () => {
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      const h = harness();
      runStdio({ LOG_LEVEL: "silent" }, h.proc);
      h.handlers.get(signal)?.();
      await vi.waitFor(() => {
        expect(h.exit).toHaveBeenCalledWith(0);
      });
    }
  });

  it("rejects invalid configuration on stderr, exits 1, and writes nothing to stdout", () => {
    const h = harness();
    const handle = runStdio({ LOG_LEVEL: "loud" }, h.proc);
    expect(handle).toBeUndefined();
    expect(h.exit).toHaveBeenCalledWith(1);
    expect(h.err.join("")).toContain("Invalid configuration");
    expect(h.out).toEqual([]);
  });
});
