/**
 * Public interface of the projects module. Other modules and the composition root import
 * from here, not from the files behind it, so the internals can change without a ripple.
 */
export { createProjectHandlers, type ProjectHandlers } from "./handlers";
export { createDrizzleProjectRepository, type ProjectRepository } from "./repository";
export { projectRoutes } from "./routes";
export { createProjectService, type ProjectService } from "./service";
export { ProjectNameTakenError, ProjectNotFoundError } from "./errors";
export type { Project, ProjectId } from "./types";
