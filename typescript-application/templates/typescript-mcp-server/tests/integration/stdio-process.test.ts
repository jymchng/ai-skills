import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { accessSync, constants, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterEach, describe, expect, it } from "vitest";

/**
 * These tests run the BUILT executables (tests/global-setup.ts rebuilds dist/ first)
 * as real child processes — the way an MCP client launches them — so they catch
 * what in-process tests cannot: a broken shebang, a missing dependency in the bundle,
 * or a stray write to stdout.
 */
const INDEX = resolve("dist/index.js");
const HTTP = resolve("dist/http.js");

const children: ChildProcessWithoutNullStreams[] = [];
afterEach(() => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
});

function launch(file: string, env: Record<string, string>) {
  const child = spawn(process.execPath, [file], {
    env: { PATH: process.env["PATH"] ?? "", ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  children.push(child);
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
  child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
  const exited = new Promise<number | null>((resolveExit) =>
    child.once("exit", (code) => {
      resolveExit(code);
    }),
  );
  return { child, exited, stdout: () => stdout, stderr: () => stderr };
}

/**
 * Waits for a condition rather than sleeping. The ceiling is generous on purpose: a
 * child process on a loaded CI runner can take many seconds to print its first line,
 * and a hang should still fail with this label before the test's own timeout does.
 */
async function until(condition: () => boolean, label: string, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe("built stdio executable", () => {
  it("has a shebang and the executable bit, so `bin` works after install", () => {
    expect(readFileSync(INDEX, "utf8").startsWith("#!/usr/bin/env node")).toBe(true);
    expect(() => {
      accessSync(INDEX, constants.X_OK);
    }).not.toThrow();
  });

  it("is driven by the official SDK client over a real stdio pipe", async () => {
    const client = new Client({ name: "stdio-test", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [INDEX],
      env: { PATH: process.env["PATH"] ?? "", LOG_LEVEL: "silent" },
      stderr: "ignore",
    });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain("search_notes");
      const result = await client.callTool({
        name: "search_notes",
        arguments: { query: "welcome" },
      });
      expect((result.structuredContent as { notes: { title: string }[] }).notes[0]?.title).toBe(
        "Welcome",
      );
      const { contents } = await client.readResource({ uri: "app://info" });
      expect(contents).toHaveLength(1);
    } finally {
      await client.close();
    }
  });

  it("writes only JSON-RPC to stdout and its logs to stderr", async () => {
    const run = launch(INDEX, { LOG_LEVEL: "info" });
    run.child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "t", version: "1" },
        },
      })}\n`,
    );
    await until(() => run.stdout().includes("\n"), "the initialize response");
    await until(() => run.stderr().includes("mcp stdio server started"), "the startup log");

    const lines = run
      .stdout()
      .split("\n")
      .filter((line) => line.length > 0);
    for (const line of lines) {
      expect((JSON.parse(line) as { jsonrpc?: string }).jsonrpc).toBe("2.0");
    }
    expect(run.stdout()).not.toContain("mcp stdio server started");
    expect(run.stderr()).toContain('"msg":"mcp stdio server started"');

    run.child.stdin.end(); // client closed the pipe: the server exits on its own
    expect(await run.exited).toBe(0);
  });

  it("exits 1 with a readable message on stderr when configuration is invalid", async () => {
    const run = launch(INDEX, { LOG_LEVEL: "loud" });
    expect(await run.exited).toBe(1);
    expect(run.stdout()).toBe("");
    expect(run.stderr()).toContain("Invalid configuration");
    expect(run.stderr()).toContain("LOG_LEVEL");
  });

  it("exits 0 on SIGTERM", async () => {
    // Signal only once the server reports it is running: a signal that lands during
    // start-up is handled by Node's default action (terminate), not by our handler.
    const run = launch(INDEX, { LOG_LEVEL: "info" });
    await until(() => run.stderr().includes("mcp stdio server started"), "the startup log");
    run.child.kill("SIGTERM");
    expect(await run.exited).toBe(0);
  });
});

describe("built HTTP executable", () => {
  it("listens, answers /health and drains on SIGTERM", async () => {
    const run = launch(HTTP, { HOST: "127.0.0.1", PORT: "0", LOG_LEVEL: "info" });
    await until(() => run.stderr().includes("mcp http server listening"), "the listening log");
    const line =
      run
        .stderr()
        .split("\n")
        .find((l) => l.includes("mcp http server listening")) ?? "{}";
    const { port } = JSON.parse(line) as { port: number };
    expect(port).toBeGreaterThan(0);

    const health = await fetch(`http://127.0.0.1:${String(port)}/health`);
    expect(health.status).toBe(200);
    expect(run.stdout()).toBe(""); // nothing to stdout, ever

    run.child.kill("SIGTERM");
    expect(await run.exited).toBe(0);
  });

  it("refuses to start unauthenticated on a public interface", async () => {
    const run = launch(HTTP, { HOST: "0.0.0.0", AUTH_MODE: "none" });
    expect(await run.exited).toBe(1);
    expect(run.stderr()).toContain("loopback");
  });
});
