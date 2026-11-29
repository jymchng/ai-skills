import type { ContentfulStatusCode } from "hono/utils/http-status";

export type ErrorCode =
  | "validation_error"
  | "unauthorized"
  | "not_found"
  | "payload_too_large"
  | "configuration_error"
  | "internal_error";

export interface AppErrorOptions {
  /** Safe to return to the caller (for example, which request field failed validation). */
  details?: unknown;
  /** For the log line only; never serialised into a response. */
  internal?: unknown;
}

/**
 * Every failure the API reports on purpose. The `message` is written for the caller; anything
 * that must stay internal (causes, configuration key names) goes in `internal`, which only
 * the logger reads.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: ContentfulStatusCode;
  readonly details: unknown;
  readonly internal: unknown;

  constructor(
    code: ErrorCode,
    status: ContentfulStatusCode,
    message: string,
    options: AppErrorOptions = {},
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = options.details;
    this.internal = options.internal;
  }
}

export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    details?: unknown;
  };
}

export function toErrorBody(error: AppError, requestId: string): ErrorBody {
  const body: ErrorBody = {
    error: { code: error.code, message: error.message, requestId },
  };
  if (error.details !== undefined) {
    body.error.details = error.details;
  }
  return body;
}
