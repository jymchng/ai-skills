import { Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { createLogger } from "../../../src/observability/logger";

function capture(): { lines: () => Record<string, unknown>[]; stream: Writable } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString("utf8"));
      callback();
    },
  });
  return {
    stream,
    lines: () =>
      chunks
        .join("")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

describe("createLogger", () => {
  it("writes one JSON object per line with the service name", () => {
    const { stream, lines } = capture();
    createLogger({ LOG_LEVEL: "info", SERVICE_NAME: "orders" }, stream).info(
      { orderId: 7 },
      "hello",
    );

    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatchObject({ service: "orders", orderId: 7, msg: "hello" });
  });

  it("honours the configured level", () => {
    const { stream, lines } = capture();
    const logger = createLogger({ LOG_LEVEL: "warn", SERVICE_NAME: "x" }, stream);
    logger.info("dropped");
    logger.warn("kept");

    expect(lines().map((line) => line.msg)).toEqual(["kept"]);
  });

  it("redacts credentials wherever they appear in a logged object", () => {
    const { stream, lines } = capture();
    createLogger({ LOG_LEVEL: "info", SERVICE_NAME: "x" }, stream).info(
      {
        req: {
          headers: { authorization: "Bearer abc.def", cookie: "sid=1", accept: "*/*" },
        },
        user: { password: "hunter2", token: "t-123", name: "Ada" },
        upstream: { apiKey: "key-456", connectionString: "postgres://u:p@h/db" },
      },
      "audit",
    );

    const serialised = JSON.stringify(lines()[0]);
    for (const secret of ["abc.def", "sid=1", "hunter2", "t-123", "key-456", "u:p@h"]) {
      expect(serialised).not.toContain(secret);
    }
    expect(serialised).toContain("[Redacted]");
    expect(serialised).toContain("Ada");
    expect(serialised).toContain("*/*");
  });
});
