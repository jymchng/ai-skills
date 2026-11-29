import { EventEmitter } from "node:events";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { registerShutdownHandlers } from "../../../src/bootstrap/shutdown";
import { silentLogger } from "../../../src/shared/logger";

describe("registerShutdownHandlers", () => {
  let target: EventEmitter;
  let exit: ReturnType<typeof vi.fn<(code: number) => void>>;

  beforeEach(() => {
    vi.useFakeTimers();
    target = new EventEmitter();
    exit = vi.fn<(code: number) => void>();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const register = (stop: () => Promise<void>, timeoutMs = 1_000): void => {
    registerShutdownHandlers({ stop, logger: silentLogger, timeoutMs, exit, target });
  };

  it.each(["SIGTERM", "SIGINT"])("stops cleanly on %s and exits 0", async (signal) => {
    const stop = vi.fn(() => Promise.resolve());
    register(stop);

    target.emit(signal);
    await vi.advanceTimersByTimeAsync(0);

    expect(stop).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("ignores a second signal while shutting down", async () => {
    const stop = vi.fn(() => Promise.resolve());
    register(stop);

    target.emit("SIGTERM");
    target.emit("SIGINT");
    await vi.advanceTimersByTimeAsync(0);

    expect(stop).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("exits 1 when stopping fails", async () => {
    register(() => Promise.reject(new Error("pool refused to close")));

    target.emit("SIGTERM");
    await vi.advanceTimersByTimeAsync(0);

    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("forces exit 1 when stopping hangs past the timeout", async () => {
    register(() => new Promise<void>(() => undefined), 500);

    target.emit("SIGTERM");
    await vi.advanceTimersByTimeAsync(499);
    expect(exit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it.each([
    ["unhandledRejection", new Error("rejected")],
    ["uncaughtException", new Error("thrown")],
  ])("drains and then exits 1 on %s", async (event, payload) => {
    const stop = vi.fn(() => Promise.resolve());
    register(stop);

    target.emit(event, payload);
    await vi.advanceTimersByTimeAsync(0);

    expect(stop).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });
});
