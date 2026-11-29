import { randomUUID } from "node:crypto";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { DomainError } from "../domain/errors";
import type { Logger } from "../observability/logger";

/** A failure the model can read and recover from (`isError: true`). */
export function toolError(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

/** A successful result with both machine-readable and human-readable renderings. */
export function structured<T extends Record<string, unknown>>(
  value: T,
): CallToolResult & {
  structuredContent: T;
} {
  return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
}

/**
 * Runs a tool body and turns every failure into a consistent `isError` result.
 *
 * - Domain errors are written for the caller, so their message is returned as is.
 * - Anything else is a bug or an infrastructure fault: it is logged in full with a
 *   reference id, and the caller sees only that id. Stack traces, SQL, file paths
 *   and connection strings never cross the protocol boundary.
 */
export async function guarded(
  tool: string,
  logger: Logger,
  body: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof DomainError) return toolError(error.message);
    const reference = randomUUID();
    logger.error({ err: error, tool, reference }, "tool failed");
    return toolError(`Internal error. Quote reference ${reference} when reporting this.`);
  }
}
