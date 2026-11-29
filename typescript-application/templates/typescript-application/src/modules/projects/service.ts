import type { Logger } from "../../shared/logger";
import { ProjectNotFoundError } from "./errors";
import type { ProjectRepository } from "./repository";
import type {
  ListProjectsRequest,
  NewProject,
  Project,
  ProjectChanges,
  ProjectId,
  ProjectPage,
} from "./types";

export interface ProjectService {
  create(input: NewProject): Promise<Project>;
  get(id: ProjectId): Promise<Project>;
  update(id: ProjectId, changes: ProjectChanges): Promise<Project>;
  remove(id: ProjectId): Promise<void>;
  list(request: ListProjectsRequest): Promise<ProjectPage>;
}

export interface ProjectServiceDependencies {
  readonly repository: ProjectRepository;
  readonly logger: Logger;
  /** Injected so tests control time. Defaults to the system clock. */
  readonly now?: () => Date;
}

/**
 * Business rules for projects. It depends on the repository port and a logger interface,
 * never on Fastify, Drizzle or pino, so it can be exercised with an in-memory repository
 * and reused behind a different transport (a queue consumer, a CLI) unchanged.
 */
export function createProjectService({
  repository,
  logger,
  now = () => new Date(),
}: ProjectServiceDependencies): ProjectService {
  return {
    async create(input) {
      const project = await repository.insert(input);
      logger.info({ projectId: project.id }, "project created");
      return project;
    },

    async get(id) {
      const project = await repository.findById(id);
      if (project === null) {
        throw new ProjectNotFoundError(id);
      }
      return project;
    },

    async update(id, changes) {
      const updated = await repository.update(id, { ...changes, updatedAt: now() });
      if (updated === null) {
        throw new ProjectNotFoundError(id);
      }
      logger.info({ projectId: id }, "project updated");
      return updated;
    },

    async remove(id) {
      const deleted = await repository.delete(id);
      if (!deleted) {
        throw new ProjectNotFoundError(id);
      }
      logger.info({ projectId: id }, "project deleted");
    },

    async list({ limit, after }) {
      // Ask for one extra row: its presence proves another page exists without a COUNT.
      const rows = await repository.list(
        after === undefined ? { limit: limit + 1 } : { limit: limit + 1, after },
      );
      const items = rows.slice(0, limit);
      const last = items.at(-1);
      const hasMore = rows.length > limit && last !== undefined;
      return {
        items,
        next: hasMore ? { createdAt: last.createdAt, id: last.id } : null,
      };
    },
  };
}
