import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { InvalidNoteError, NoteNotFoundError } from "../../src/domain/errors";
import { createLogger } from "../../src/observability/logger";
import { guarded, structured, toolError } from "../../src/server/errors";
import { firstText, silentLogger } from "../helpers/fixtures";

function captureLogger() {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString("utf8"));
      callback();
    },
  });
  return { logger: createLogger("info", sink), lines };
}

describe("guarded", () => {
  it("returns the tool's own result untouched", async () => {
    const result = await guarded("t", silentLogger, () =>
      Promise.resolve(structured({ ok: true })),
    );
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({ ok: true });
  });

  it("returns a domain error's message as a recoverable tool error", async () => {
    const missing = await guarded("t", silentLogger, () =>
      Promise.reject(new NoteNotFoundError("x")),
    );
    expect(missing.isError).toBe(true);
    expect(firstText(missing)).toBe('No note with id "x".');
    const invalid = await guarded("t", silentLogger, () =>
      Promise.reject(new InvalidNoteError("Bad title")),
    );
    expect(firstText(invalid)).toBe("Bad title");
  });

  it("hides unexpected failures behind a reference id and logs the real cause", async () => {
    const { logger, lines } = captureLogger();
    const secret = "postgres://admin:hunter2@db.internal:5432/app";
    const result = await guarded("get_note", logger, () =>
      Promise.reject(new Error(`connect failed: ${secret}`)),
    );
    expect(result.isError).toBe(true);
    const text = firstText(result);
    expect(text).toMatch(/^Internal error\. Quote reference [0-9a-f-]{36} when reporting this\.$/);
    expect(text).not.toContain("hunter2");
    const reference = /reference ([0-9a-f-]{36})/.exec(text)?.[1];
    const logged = lines.join("");
    expect(logged).toContain(reference);
    expect(logged).toContain("connect failed");
  });

  it("treats a thrown non-Error as unexpected too", async () => {
    // Code outside our control can throw anything, including a bare string.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const result = await guarded("t", silentLogger, () => Promise.reject("boom"));
    expect(firstText(result)).toMatch(/^Internal error/);
  });
});

describe("result helpers", () => {
  it("toolError marks the result as a failure the model can read", () => {
    expect(toolError("nope")).toEqual({ isError: true, content: [{ type: "text", text: "nope" }] });
  });

  it("structured renders the same value both ways", () => {
    const value = { a: 1, b: ["x"] };
    const result = structured(value);
    expect(result.structuredContent).toBe(value);
    expect(JSON.parse(firstText(result))).toEqual(value);
  });
});

describe("createLogger", () => {
  it("writes JSON lines to the destination it is given", () => {
    const { logger, lines } = captureLogger();
    logger.info({ noteId: "n1" }, "hello");
    const entry = JSON.parse(lines.join("")) as Record<string, unknown>;
    expect(entry).toMatchObject({ level: 30, msg: "hello", noteId: "n1" });
    expect(entry).not.toHaveProperty("pid");
  });

  it("redacts credentials even when logged by mistake", () => {
    const { logger, lines } = captureLogger();
    logger.info(
      {
        token: "tok-123",
        headers: { authorization: "Bearer abc" },
        req: { headers: { authorization: "Bearer def" } },
      },
      "x",
    );
    const out = lines.join("");
    expect(out).not.toContain("tok-123");
    expect(out).not.toContain("Bearer abc");
    expect(out).not.toContain("Bearer def");
    expect(out).toContain("[redacted]");
  });

  it("defaults to stderr, never stdout", () => {
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      createLogger("info").info("to stderr");
      expect(stderr).toHaveBeenCalled();
      expect(stdout).not.toHaveBeenCalled();
    } finally {
      stderr.mockRestore();
      stdout.mockRestore();
    }
  });
});
