/**
 * The project contract, in one place.
 *
 * WHY one module instead of a schema per caller: the REST route, the Server
 * Action and any future client form must reject exactly the same inputs. One
 * definition means "a valid project" cannot drift between transports, and
 * `z.infer` keeps the TypeScript type and the runtime check in lockstep rather
 * than trusting a hand-written type that nobody validates against.
 *
 * WHY the status values are read from the database schema instead of retyped:
 * `ProjectStatus` is the enum Postgres enforces. Reading it means a value that
 * disappears from the schema becomes a compile error here, not a 500 at insert
 * time.
 */

import { z } from "zod";

import { ProjectStatus } from "@/db/schema/projects";

/** The enum values as a tuple, which is the shape `z.enum` accepts. */
const statusValues = [
  ProjectStatus.active,
  ProjectStatus.archived,
  ProjectStatus.completed,
] as const;

export const projectStatusSchema = z.enum(statusValues);

export const orgSlugSchema = z
  .string()
  .min(1, "The organisation is required.")
  .max(120, "That organisation slug is too long.")
  .regex(/^[a-z0-9][a-z0-9-]*$/i, "That organisation slug is not valid.");

export const projectNameSchema = z
  .string()
  .trim()
  .min(1, "Give the project a name.")
  .max(120, "Project names are limited to 120 characters.");

export const projectDescriptionSchema = z
  .string()
  .trim()
  .max(1000, "Descriptions are limited to 1000 characters.")
  .optional()
  .transform((value) => (value === "" ? undefined : value));

/** Body of `POST /api/organisations/:orgSlug/projects` and of the Server Action. */
export const createProjectSchema = z.object({
  orgSlug: orgSlugSchema,
  name: projectNameSchema,
  description: projectDescriptionSchema,
  status: projectStatusSchema.default(ProjectStatus.active),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

/** 1-based page number; `"2"` from a query string is coerced, `"abc"` is not. */
export const projectPageSchema = z.coerce.number().int().min(1).max(10_000).default(1);

/** Query string of `GET /api/organisations/:orgSlug/projects`. */
export const projectListQuerySchema = z.object({
  status: projectStatusSchema.optional(),
  page: projectPageSchema,
});

export type ProjectListQuery = z.infer<typeof projectListQuerySchema>;

/** Body of `PATCH /api/organisations/:orgSlug/projects`. */
export const updateProjectStatusSchema = z.object({
  projectId: z.string().uuid("That project id is not valid."),
  status: projectStatusSchema,
});

export type UpdateProjectStatusInput = z.infer<typeof updateProjectStatusSchema>;
