import { randomUUID } from "node:crypto";

import { ProjectNameTakenError } from "../../src/modules/projects/errors";
import type { ProjectRepository } from "../../src/modules/projects/repository";
import {
  asProjectId,
  type NewProject,
  type Project,
  type ProjectId,
} from "../../src/modules/projects/types";

export interface InMemoryProjectRepository extends ProjectRepository {
  /** Test helper: every stored project, in insertion order. */
  all(): readonly Project[];
}

/**
 * A repository that behaves like the PostgreSQL one for everything the service relies on:
 * unique names, newest-first ordering with id as the tie-breaker, and strictly-after
 * keyset cursors. Unit tests use it; the integration suite proves the real one agrees.
 */
export function createInMemoryProjectRepository(
  now: () => Date = () => new Date(),
): InMemoryProjectRepository {
  const rows = new Map<ProjectId, Project>();

  const assertNameFree = (name: string, ignoring?: ProjectId): void => {
    for (const row of rows.values()) {
      if (row.name === name && row.id !== ignoring) {
        throw new ProjectNameTakenError(name);
      }
    }
  };

  return {
    all: () => [...rows.values()],

    insert(project: NewProject) {
      assertNameFree(project.name);
      const stamp = now();
      const created: Project = {
        id: asProjectId(randomUUID()),
        name: project.name,
        description: project.description,
        createdAt: stamp,
        updatedAt: stamp,
      };
      rows.set(created.id, created);
      return Promise.resolve(created);
    },

    findById: (id) => Promise.resolve(rows.get(id) ?? null),

    update(id, changes) {
      const current = rows.get(id);
      if (current === undefined) {
        return Promise.resolve(null);
      }
      if (changes.name !== undefined) {
        assertNameFree(changes.name, id);
      }
      const updated: Project = {
        ...current,
        ...(changes.name === undefined ? {} : { name: changes.name }),
        ...(changes.description === undefined
          ? {}
          : { description: changes.description }),
        updatedAt: changes.updatedAt,
      };
      rows.set(id, updated);
      return Promise.resolve(updated);
    },

    delete: (id) => Promise.resolve(rows.delete(id)),

    list({ limit, after }) {
      const ordered = [...rows.values()].sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
      );
      const page = ordered.filter(
        (row) =>
          after === undefined ||
          row.createdAt.getTime() < after.createdAt.getTime() ||
          (row.createdAt.getTime() === after.createdAt.getTime() && row.id < after.id),
      );
      return Promise.resolve(page.slice(0, limit));
    },
  };
}
