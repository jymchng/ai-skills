import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { ZodType } from "zod";

import { AppError } from "./errors";

/**
 * `zValidator` with one house rule: a failed validation becomes our typed `AppError`, so the
 * caller gets the same error envelope from every route instead of a library-shaped body.
 */
export function validate<Target extends keyof ValidationTargets, Schema extends ZodType>(
  target: Target,
  schema: Schema,
) {
  return zValidator(target, schema, (result) => {
    if (!result.success) {
      throw new AppError("validation_error", 400, "The request is invalid.", {
        details: result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
  });
}
