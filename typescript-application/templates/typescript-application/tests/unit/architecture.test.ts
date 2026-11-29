import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Architecture rules, checked as tests so a violation fails CI with a message naming the
 * file and the import rather than surfacing months later as an unreviewable tangle.
 */
const SRC = path.resolve("src");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);
    return statSync(full).isDirectory()
      ? sourceFiles(full)
      : full.endsWith(".ts")
        ? [full]
        : [];
  });
}

const IMPORT_PATTERN = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;

function specifiersOf(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(IMPORT_PATTERN)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
}

function resolveRelative(from: string, specifier: string): string | undefined {
  const base = path.resolve(path.dirname(from), specifier);
  return [`${base}.ts`, path.join(base, "index.ts")].find((candidate) =>
    existsSync(candidate),
  );
}

const files = sourceFiles(SRC);
const relative = (file: string): string =>
  path.relative(SRC, file).split(path.sep).join("/");

describe("module boundaries", () => {
  it("finds the source tree", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it("has no circular imports", () => {
    const graph = new Map<string, string[]>(
      files.map((file) => [
        file,
        specifiersOf(file)
          .filter((specifier) => specifier.startsWith("."))
          .flatMap((specifier) => resolveRelative(file, specifier) ?? []),
      ]),
    );

    const visiting: string[] = [];
    const done = new Set<string>();
    const cycles: string[] = [];

    const visit = (file: string): void => {
      if (done.has(file)) {
        return;
      }
      const at = visiting.indexOf(file);
      if (at !== -1) {
        cycles.push([...visiting.slice(at), file].map(relative).join(" -> "));
        return;
      }
      visiting.push(file);
      for (const next of graph.get(file) ?? []) {
        visit(next);
      }
      visiting.pop();
      done.add(file);
    };

    files.forEach(visit);
    expect(cycles).toEqual([]);
  });

  it("keeps business rules free of transport, ORM and driver imports", () => {
    const FORBIDDEN_PACKAGES = ["fastify", "drizzle-orm", "postgres", "pino"];
    const BUSINESS_FILE = /^modules\/[^/]+\/(service|types|schemas|errors|handlers)\.ts$/;

    const violations = files
      .filter((file) => BUSINESS_FILE.test(relative(file)))
      .flatMap((file) =>
        specifiersOf(file)
          .filter(
            (specifier) =>
              specifier.includes("infrastructure/") ||
              FORBIDDEN_PACKAGES.some(
                (name) => specifier === name || specifier.startsWith(`${name}/`),
              ),
          )
          .map((specifier) => `${relative(file)} imports ${specifier}`),
      );

    expect(violations).toEqual([]);
  });

  it("lets only repositories and the composition root touch the database layer", () => {
    const ALLOWED =
      /^(modules\/[^/]+\/repository\.ts|bootstrap\/dependencies\.ts|infrastructure\/.*)$/;

    const violations = files
      .filter((file) => !ALLOWED.test(relative(file)))
      .flatMap((file) =>
        specifiersOf(file)
          .filter((specifier) => specifier.includes("infrastructure/database"))
          .map((specifier) => `${relative(file)} imports ${specifier}`),
      );

    expect(violations).toEqual([]);
  });

  it("never imports from the test tree", () => {
    const violations = files.flatMap((file) =>
      specifiersOf(file)
        .filter((specifier) => /(^|\/)tests?\//.test(specifier))
        .map((specifier) => `${relative(file)} imports ${specifier}`),
    );
    expect(violations).toEqual([]);
  });
});
