import { ConflictError, NotFoundError } from "../../errors/app-error";

export class ProjectNotFoundError extends NotFoundError {
  constructor(readonly projectId: string) {
    super("The project was not found.");
  }
}

export class ProjectNameTakenError extends ConflictError {
  constructor(readonly projectName: string) {
    super("A project with this name already exists.");
  }
}
