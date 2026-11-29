import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import postgres from "postgres";

/**
 * Shared state for the end-to-end suite.
 *
 * WHY a generated state file instead of fixtures checked into the repo: the
 * journeys need a real account with a real password hash, and only the
 * application can produce one (Better Auth owns the hashing). The global setup
 * creates the accounts once and writes what it created here; every spec reads
 * it, so no spec has to guess an id, an email or an organisation slug.
 */
export interface E2eState {
  readonly runId: string;
  readonly password: string;
  /** Owner of `orgSlug`. Has storage state, so tests start signed in. */
  readonly ownerEmail: string;
  /** Owner of `otherOrgSlug`. Never signs in; exists to prove isolation. */
  readonly otherEmail: string;
  readonly orgSlug: string;
  readonly otherOrgSlug: string;
  readonly projectId: string | null;
}

export const STATE_PATH = fileURLToPath(new URL("./.auth/state.json", import.meta.url));

export function loadState(): E2eState {
  return JSON.parse(readFileSync(STATE_PATH, "utf8")) as E2eState;
}

/**
 * The database the suite is allowed to touch.
 *
 * WHY the assertion: Playwright inserts rows directly, so a suite that ran
 * against the development database would leave junk behind (or delete someone's
 * work). Refusing to run without an explicit test URL is the only safe default.
 */
function e2eDatabaseUrl(): string {
  const url = process.env["E2E_DATABASE_URL"] ?? process.env["TEST_DATABASE_URL"];

  if (!url) {
    throw new Error(
      "Set TEST_DATABASE_URL (or E2E_DATABASE_URL) to a disposable PostgreSQL database before running the end-to-end suite.",
    );
  }

  return url;
}

export function createSql() {
  return postgres(e2eDatabaseUrl(), { max: 1, prepare: false, onnotice: () => {} });
}
