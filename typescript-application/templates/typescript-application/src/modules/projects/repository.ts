import { desc, eq, sql } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client";
import { isUniqueViolation } from "../../infrastructure/database/errors";
import { projects, type ProjectRow } from "../../infrastructure/database/schema";
import { ProjectNameTakenError } from "./errors";
import type {
  ListProjectsRequest,
  NewProject,
  Project,
  ProjectId,
  ProjectUpdate,
} from "./types";

/** The persistence port the service depends on. */
export interface ProjectRepository {
  insert(project: NewProject): Promise<Project>;
  findById(id: ProjectId): Promise<Project | null>;
  /** Returns `null` when no project has that id. */
  update(id: ProjectId, changes: ProjectUpdate): Promise<Project | null>;
  /** Returns whether a project was deleted. */
  delete(id: ProjectId): Promise<boolean>;
  /** Newest first, ties broken by id. Returns at most `request.limit` rows. */
  list(request: ListProjectsRequest): Promise<readonly Project[]>;
}

const NAME_CONSTRAINT = "projects_name_unique";

function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createDrizzleProjectRepository(db: Database): ProjectRepository {
  return {
    async insert(project) {
      try {
        const [row] = await db
          .insert(projects)
          .values({ name: project.name, description: project.description })
          .returning();
        return toProject(requireRow(row));
      } catch (error) {
        if (isUniqueViolation(error, NAME_CONSTRAINT)) {
          throw new ProjectNameTakenError(project.name);
        }
        throw error;
      }
    },

    async findById(id) {
      const [row] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
      return row === undefined ? null : toProject(row);
    },

    async update(id, changes) {
      try {
        const [row] = await db
          .update(projects)
          .set({
            updatedAt: changes.updatedAt,
            ...(changes.name === undefined ? {} : { name: changes.name }),
            ...(changes.description === undefined
              ? {}
              : { description: changes.description }),
          })
          .where(eq(projects.id, id))
          .returning();
        return row === undefined ? null : toProject(row);
      } catch (error) {
        if (changes.name !== undefined && isUniqueViolation(error, NAME_CONSTRAINT)) {
          throw new ProjectNameTakenError(changes.name);
        }
        throw error;
      }
    },

    async delete(id) {
      const rows = await db.delete(projects).where(eq(projects.id, id)).returning({
        id: projects.id,
      });
      return rows.length > 0;
    },

    async list({ limit, after }) {
      const rows = await db
        .select()
        .from(projects)
        .where(
          after === undefined
            ? undefined
            : // Row comparison keeps the keyset condition a single index range scan.
              sql`(${projects.createdAt}, ${projects.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
        )
        .orderBy(desc(projects.createdAt), desc(projects.id))
        .limit(limit);
      return rows.map(toProject);
    },
  };
}

function requireRow(row: ProjectRow | undefined): ProjectRow {
  if (row === undefined) {
    throw new Error("INSERT ... RETURNING produced no row");
  }
  return row;
}
