/** PostgreSQL error code for `unique_violation`. */
const UNIQUE_VIOLATION = "23505";

interface PostgresErrorShape {
  readonly code?: unknown;
  readonly constraint_name?: unknown;
  readonly cause?: unknown;
}

/**
 * True when `error` (or anything in its `cause` chain) is a PostgreSQL unique violation,
 * optionally on a specific constraint or index.
 *
 * Drizzle wraps driver errors in a query error and keeps the original as `cause`, so the
 * chain has to be walked: checking only the top-level error silently stops matching after
 * a library upgrade.
 */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 5 && typeof current === "object" && current !== null;
    depth += 1
  ) {
    const candidate = current as PostgresErrorShape;
    if (candidate.code === UNIQUE_VIOLATION) {
      return constraint === undefined || candidate.constraint_name === constraint;
    }
    current = candidate.cause;
  }
  return false;
}
