import { z } from "zod";

import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "../../shared/pagination";

/**
 * HTTP contracts. Fastify validates requests against these before a handler runs, derives
 * the handler's types from them, serialises responses through them, and feeds them to the
 * OpenAPI document, so there is one definition of each shape.
 */

const name = z.string().trim().min(1).max(100).describe("Unique project name.");
const description = z.string().trim().max(1000).nullable();

export const projectIdParamsSchema = z.object({
  id: z.uuid().describe("Project identifier."),
});

export const createProjectBodySchema = z.strictObject({
  name,
  description: description.optional().default(null),
});

export const updateProjectBodySchema = z
  .strictObject({
    name: name.optional(),
    description: description.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    error: "Provide at least one field to update.",
  });

export const listProjectsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z
    .string()
    .min(1)
    .max(512)
    .optional()
    .describe("Opaque cursor from a previous page."),
});

export const projectResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const projectListResponseSchema = z.object({
  items: z.array(projectResponseSchema),
  nextCursor: z.string().nullable().describe("Null on the last page."),
});

/** The decoded contents of a pagination cursor. */
export const cursorPayloadSchema = z.object({
  createdAt: z.iso.datetime(),
  id: z.uuid(),
});

export type CreateProjectBody = z.infer<typeof createProjectBodySchema>;
export type UpdateProjectBody = z.infer<typeof updateProjectBodySchema>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;
export type ProjectResponse = z.infer<typeof projectResponseSchema>;
export type ProjectListResponse = z.infer<typeof projectListResponseSchema>;
