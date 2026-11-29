import { decodeCursor, encodeCursor } from "../../shared/pagination";
import {
  cursorPayloadSchema,
  type CreateProjectBody,
  type ListProjectsQuery,
  type ProjectListResponse,
  type ProjectResponse,
  type UpdateProjectBody,
} from "./schemas";
import type { ProjectService } from "./service";
import {
  asProjectId,
  type Project,
  type ProjectChanges,
  type ProjectCursor,
} from "./types";

/**
 * Translates between the HTTP shapes (validated bodies, ISO strings, opaque cursors) and
 * the domain. The functions take already-validated input and return plain data; routes.ts
 * owns status codes and Fastify specifics, so this file can be tested without a server.
 */
export interface ProjectHandlers {
  create(body: CreateProjectBody): Promise<ProjectResponse>;
  get(id: string): Promise<ProjectResponse>;
  update(id: string, body: UpdateProjectBody): Promise<ProjectResponse>;
  remove(id: string): Promise<void>;
  list(query: ListProjectsQuery): Promise<ProjectListResponse>;
}

export function toProjectResponse(project: Project): ProjectResponse {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

function toCursor(token: string): ProjectCursor {
  const payload = decodeCursor(token, cursorPayloadSchema);
  return { createdAt: new Date(payload.createdAt), id: asProjectId(payload.id) };
}

function toChanges(body: UpdateProjectBody): ProjectChanges {
  // Spread conditionally: with exactOptionalPropertyTypes an explicit `undefined` is not
  // the same as an absent key, and "absent" is what means "leave this field alone".
  return {
    ...(body.name === undefined ? {} : { name: body.name }),
    ...(body.description === undefined ? {} : { description: body.description }),
  };
}

export function createProjectHandlers(service: ProjectService): ProjectHandlers {
  return {
    async create(body) {
      return toProjectResponse(
        await service.create({ name: body.name, description: body.description }),
      );
    },

    async get(id) {
      return toProjectResponse(await service.get(asProjectId(id)));
    },

    async update(id, body) {
      return toProjectResponse(await service.update(asProjectId(id), toChanges(body)));
    },

    async remove(id) {
      await service.remove(asProjectId(id));
    },

    async list(query) {
      const after = query.cursor === undefined ? undefined : toCursor(query.cursor);
      const page = await service.list(
        after === undefined ? { limit: query.limit } : { limit: query.limit, after },
      );
      return {
        items: page.items.map(toProjectResponse),
        nextCursor:
          page.next === null
            ? null
            : encodeCursor({
                createdAt: page.next.createdAt.toISOString(),
                id: page.next.id,
              }),
      };
    },
  };
}
