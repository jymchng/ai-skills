import { describe, expect, it } from "vitest";

import { getConfig, logLevelFrom } from "../../src/lib/config";
import { safeEqual } from "../../src/lib/crypto";
import { AppError, toErrorBody } from "../../src/lib/errors";
import { createLogger, type LogLevel } from "../../src/lib/logger";
import { createMemoryNoteStore, InvalidCursorError } from "../../src/modules/notes/store";

describe("safeEqual", () => {
  it("is true only for identical strings", async () => {
    expect(await safeEqual("same-secret-value", "same-secret-value")).toBe(true);
    expect(await safeEqual("same-secret-value", "same-secret-valuf")).toBe(false);
    expect(await safeEqual("short", "a-much-longer-value")).toBe(false);
    expect(await safeEqual("", "")).toBe(true);
    expect(await safeEqual("", "x")).toBe(false);
  });
});

describe("createLogger", () => {
  function capture(threshold: LogLevel) {
    const lines: { level: LogLevel; parsed: Record<string, unknown> }[] = [];
    const logger = createLogger(
      threshold,
      (level, line) => {
        lines.push({ level, parsed: JSON.parse(line) as Record<string, unknown> });
      },
      { service: "test" },
    );
    return { logger, lines };
  }

  it("drops entries below the threshold and emits JSON at or above it", () => {
    const { logger, lines } = capture("warn");
    logger.debug("d");
    logger.info("i");
    logger.warn("w", { code: 1 });
    logger.error("e");

    expect(lines.map((line) => line.level)).toEqual(["warn", "error"]);
    expect(lines[0]?.parsed).toEqual({ level: "warn", message: "w", service: "test", code: 1 });
  });

  it("never lets a caller's field overwrite level or message", () => {
    const { logger, lines } = capture("debug");
    logger.error("real message", { message: "forged", level: "debug" });
    expect(lines[0]?.parsed).toMatchObject({ level: "error", message: "real message" });
  });

  it("emits every level at the debug threshold", () => {
    const { logger, lines } = capture("debug");
    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");
    expect(lines).toHaveLength(4);
  });

  it("writes through console by default", () => {
    // The default sink is the one place `console` is allowed; this proves it does not throw.
    expect(() => {
      createLogger("error").debug("filtered out, so nothing is written");
    }).not.toThrow();
  });
});

describe("config", () => {
  it("parses valid bindings, applying the LOG_LEVEL default", () => {
    const config = getConfig({ APP_NAME: "a", API_TOKEN: "0123456789abcdef" });
    expect(config).toEqual({ APP_NAME: "a", LOG_LEVEL: "info", API_TOKEN: "0123456789abcdef" });
  });

  it("memoises per env object", () => {
    const env = { APP_NAME: "a", API_TOKEN: "0123456789abcdef" };
    expect(getConfig(env)).toBe(getConfig(env));
  });

  it("throws a configuration_error that names invalid keys only internally", () => {
    try {
      getConfig({ APP_NAME: "", API_TOKEN: "short" });
      expect.unreachable("getConfig should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.code).toBe("configuration_error");
      expect(appError.details).toBeUndefined();
      expect(appError.internal).toEqual({ invalidKeys: ["APP_NAME", "API_TOKEN"] });
    }
  });

  it("derives a log level tolerantly", () => {
    expect(logLevelFrom({ LOG_LEVEL: "warn" })).toBe("warn");
    expect(logLevelFrom({ LOG_LEVEL: "nonsense" })).toBe("info");
    expect(logLevelFrom({})).toBe("info");
  });
});

describe("errors", () => {
  it("omits details when there are none and includes them when present", () => {
    const plain = toErrorBody(new AppError("not_found", 404, "gone"), "req-1");
    const detailed = toErrorBody(
      new AppError("validation_error", 400, "bad", { details: [{ path: "x" }] }),
      "req-2",
    );
    expect(plain).toEqual({ error: { code: "not_found", message: "gone", requestId: "req-1" } });
    expect(detailed.error.details).toEqual([{ path: "x" }]);
  });
});

describe("memory note store", () => {
  it("is deterministic with injected id and clock", async () => {
    let counter = 0;
    const store = createMemoryNoteStore({
      newId: () => `id-${String((counter += 1))}`,
      now: () => new Date("2026-01-02T03:04:05.000Z"),
    });
    const note = await store.create({ title: "t", body: "b" });
    expect(note).toEqual({
      id: "id-1",
      title: "t",
      body: "b",
      createdAt: "2026-01-02T03:04:05.000Z",
    });
    expect(await store.get("id-1")).toEqual(note);
    expect(await store.get("missing")).toBeNull();
    expect(await store.delete("id-1")).toBe(true);
    expect(await store.delete("id-1")).toBe(false);
  });

  it("rejects an unknown cursor with a typed error", async () => {
    const store = createMemoryNoteStore();
    await expect(store.list({ limit: 5, after: "nope" })).rejects.toBeInstanceOf(
      InvalidCursorError,
    );
  });

  it("returns a null cursor on the last page and a cursor otherwise", async () => {
    const store = createMemoryNoteStore();
    await store.create({ title: "1", body: "" });
    await store.create({ title: "2", body: "" });
    const first = await store.list({ limit: 1 });
    expect(first.nextCursor).toBe(first.items[0]?.id);
    const last = await store.list({ limit: 1, after: first.nextCursor ?? "" });
    expect(last.items[0]?.title).toBe("2");
    expect(last.nextCursor).toBeNull();
  });
});
