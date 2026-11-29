import { describe, expect, it } from "vitest";

import {
  AppError,
  ConflictError,
  DependencyUnavailableError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  UnauthenticatedError,
  ValidationError,
  isAppError,
} from "../../../src/errors/app-error";

// Typed explicitly: left to inference, every row is typed as the first row's subclass.
const cases: readonly (readonly [AppError, number, string])[] = [
  [new ValidationError(), 400, "VALIDATION_ERROR"],
  [new UnauthenticatedError(), 401, "UNAUTHENTICATED"],
  [new ForbiddenError(), 403, "FORBIDDEN"],
  [new NotFoundError(), 404, "NOT_FOUND"],
  [new ConflictError(), 409, "CONFLICT"],
  [new RateLimitedError(), 429, "RATE_LIMITED"],
  [new DependencyUnavailableError(), 503, "DEPENDENCY_UNAVAILABLE"],
];

describe("application errors", () => {
  it.each(cases)("%s maps to a fixed status and code", (error, statusCode, code) => {
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(statusCode);
    expect(error.code).toBe(code);
    expect(error.message.length).toBeGreaterThan(0);
  });

  it("names itself after its class so logs are readable", () => {
    expect(new NotFoundError().name).toBe("NotFoundError");
  });

  it("keeps the original failure as `cause` and the field problems as `details`", () => {
    const cause = new Error("driver said no");
    const error = new ConflictError("Name taken.", {
      cause,
      details: [{ path: "body.name", message: "taken" }],
    });

    expect(error.cause).toBe(cause);
    expect(error.details).toEqual([{ path: "body.name", message: "taken" }]);
  });

  it("is told apart from ordinary errors", () => {
    expect(isAppError(new NotFoundError())).toBe(true);
    expect(isAppError(new Error("plain"))).toBe(false);
    expect(isAppError({ statusCode: 404 })).toBe(false);
  });
});
