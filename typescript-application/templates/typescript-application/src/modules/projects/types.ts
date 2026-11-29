/**
 * Domain types for the projects module. Nothing here knows about HTTP, SQL or logging.
 */

/** A UUID that is known to identify a project. Created only at trust boundaries. */
export type ProjectId = string & { readonly __brand: "ProjectId" };

export interface Project {
  readonly id: ProjectId;
  readonly name: string;
  readonly description: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewProject {
  readonly name: string;
  readonly description: string | null;
}

/** Fields a caller may change. An omitted field is left as it is. */
export interface ProjectChanges {
  readonly name?: string;
  readonly description?: string | null;
}

/** What a repository applies: the caller's changes plus the new modification time. */
export interface ProjectUpdate extends ProjectChanges {
  readonly updatedAt: Date;
}

/** Position in the (created_at, id) descending ordering used for pagination. */
export interface ProjectCursor {
  readonly createdAt: Date;
  readonly id: ProjectId;
}

export interface ListProjectsRequest {
  /** Page size, 1 or more. */
  readonly limit: number;
  /** Return only projects strictly after this position. */
  readonly after?: ProjectCursor;
}

export interface ProjectPage {
  readonly items: readonly Project[];
  /** Present when more items follow; pass it as `after` to get the next page. */
  readonly next: ProjectCursor | null;
}

export function asProjectId(value: string): ProjectId {
  return value as ProjectId;
}
