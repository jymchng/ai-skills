import { execFileSync } from "node:child_process";

/**
 * Rebuilds dist/ before any test runs, so the stdio test always spawns the code that
 * is about to ship rather than a stale build from last week.
 */
export default function setup(): void {
  execFileSync("pnpm", ["exec", "tsup"], { stdio: "inherit" });
}
