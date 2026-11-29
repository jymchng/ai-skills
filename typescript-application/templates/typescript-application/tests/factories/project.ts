import { randomUUID } from "node:crypto";

import {
  asProjectId,
  type NewProject,
  type Project,
} from "../../src/modules/projects/types";

let sequence = 0;

/** A valid creation payload with a unique name; override any field. */
export function buildNewProject(overrides: Partial<NewProject> = {}): NewProject {
  sequence += 1;
  return {
    name: `Project ${String(sequence)}`,
    description: null,
    ...overrides,
  };
}

/** A complete stored project, for tests that need one without a repository. */
export function buildProject(overrides: Partial<Project> = {}): Project {
  const stamp = new Date("2026-01-15T10:00:00.000Z");
  return {
    id: asProjectId(randomUUID()),
    createdAt: stamp,
    updatedAt: stamp,
    ...buildNewProject(),
    ...overrides,
  };
}
