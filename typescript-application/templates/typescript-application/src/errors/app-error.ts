/**
 * Application error model.
 *
 * Every failure the API reports on purpose is an `AppError` with a stable machine-readable
 * `code`, an HTTP status and a message that is safe to show to a client. Anything else that
 * reaches the error handler is treated as a defect and reported as a generic 500.
 */
export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "DEPENDENCY_UNAVAILABLE"
  | "REQUEST_REJECTED"
  | "INTERNAL_ERROR";

export interface ErrorDetail {
  /** Where the problem is, e.g. `body.name` or `query.limit`. */
  readonly path: string;
  readonly message: string;
}

export interface AppErrorOptions {
  readonly cause?: unknown;
  readonly details?: readonly ErrorDetail[];
}

export class AppError extends Error {
  readonly details: readonly ErrorDetail[] | undefined;

  constructor(
    readonly code: ErrorCode,
    readonly statusCode: number,
    message: string,
    options: AppErrorOptions = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.details = options.details;
  }
}

export class ValidationError extends AppError {
  constructor(message = "The request is invalid.", options: AppErrorOptions = {}) {
    super("VALIDATION_ERROR", 400, message, options);
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = "Authentication is required.", options: AppErrorOptions = {}) {
    super("UNAUTHENTICATED", 401, message, options);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "You do not have access to this resource.",
    options: AppErrorOptions = {},
  ) {
    super("FORBIDDEN", 403, message, options);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "The resource was not found.", options: AppErrorOptions = {}) {
    super("NOT_FOUND", 404, message, options);
  }
}

export class ConflictError extends AppError {
  constructor(
    message = "The request conflicts with the current state.",
    options: AppErrorOptions = {},
  ) {
    super("CONFLICT", 409, message, options);
  }
}

export class RateLimitedError extends AppError {
  constructor(message = "Too many requests.", options: AppErrorOptions = {}) {
    super("RATE_LIMITED", 429, message, options);
  }
}

/** A dependency (database, upstream API) is down or too slow. Maps to 503. */
export class DependencyUnavailableError extends AppError {
  constructor(
    message = "A required dependency is unavailable.",
    options: AppErrorOptions = {},
  ) {
    super("DEPENDENCY_UNAVAILABLE", 503, message, options);
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}
