import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from "fastify-type-provider-zod";

import { isAppError, type ErrorCode, type ErrorDetail } from "./app-error";
import type { ErrorResponse } from "./schemas";

interface Failure {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly message: string;
  readonly details?: readonly ErrorDetail[] | undefined;
}

const INTERNAL: Failure = {
  statusCode: 500,
  code: "INTERNAL_ERROR",
  message: "Internal server error.",
};

function describe(error: unknown): Failure {
  if (isAppError(error)) {
    return {
      statusCode: error.statusCode,
      code: error.code,
      message: error.message,
      details: error.details,
    };
  }

  if (hasZodFastifySchemaValidationErrors(error)) {
    const context = error.validationContext ?? "request";
    return {
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "The request is invalid.",
      details: error.validation.map((issue) => ({
        path: [context, ...issue.instancePath.split("/").filter(Boolean)].join("."),
        message: issue.message ?? "Invalid value.",
      })),
    };
  }

  if (isResponseSerializationError(error)) {
    // The server produced a response that violates its own contract: a defect, not a
    // client error. The issue list stays in the log, not in the response.
    return INTERNAL;
  }

  if (isFastifyClientError(error)) {
    // Malformed JSON, unsupported media type, oversized body: Fastify's own messages are
    // written for clients and contain no internals.
    return {
      statusCode: error.statusCode,
      code: "REQUEST_REJECTED",
      message: error.message,
    };
  }

  return INTERNAL;
}

function isFastifyClientError(
  error: unknown,
): error is FastifyError & { statusCode: number } {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const { statusCode } = error as { statusCode?: unknown };
  return typeof statusCode === "number" && statusCode >= 400 && statusCode < 500;
}

/**
 * The single place errors become responses. Rules:
 *  - The body always uses the `{ error: { code, message, requestId, details? } }` envelope.
 *  - Messages reaching the client come from `AppError`s, Zod validation or Fastify's own
 *    4xx errors; everything else is a generic 500. Stack traces and driver messages are
 *    logged, never sent.
 *  - 5xx is logged at `error` with the full error; 4xx at `info` with only the code, since
 *    a rejected request is the client's doing and its stack trace is noise.
 */
export function errorHandler(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  const failure = describe(error);

  if (failure.statusCode >= 500) {
    request.log.error({ err: error, code: failure.code }, "request failed");
  } else {
    request.log.info(
      { code: failure.code, statusCode: failure.statusCode },
      "request rejected",
    );
  }

  const body: ErrorResponse = {
    error: {
      code: failure.code,
      message: failure.message,
      requestId: request.id,
      ...(failure.details === undefined ? {} : { details: [...failure.details] }),
    },
  };
  return reply.code(failure.statusCode).send(body);
}

export function notFoundHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  const body: ErrorResponse = {
    error: {
      code: "NOT_FOUND",
      message: "Route not found.",
      requestId: request.id,
    },
  };
  return reply.code(404).send(body);
}
