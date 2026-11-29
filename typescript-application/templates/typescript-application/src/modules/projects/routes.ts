import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

import { errorResponseSchema } from "../../errors/schemas";
import type { ProjectHandlers } from "./handlers";
import {
  createProjectBodySchema,
  listProjectsQuerySchema,
  projectIdParamsSchema,
  projectListResponseSchema,
  projectResponseSchema,
  updateProjectBodySchema,
} from "./schemas";

const TAGS = ["projects"];

/**
 * Registers the `/projects` routes. Mount it under a prefix (`/api/v1`) with
 * `app.register(projectRoutes(handlers), { prefix: "/api/v1" })`.
 */
export function projectRoutes(handlers: ProjectHandlers): FastifyPluginAsyncZod {
  // Fastify plugins are async by contract even when registration needs no await.
  // eslint-disable-next-line @typescript-eslint/require-await
  return async (app) => {
    app.post(
      "/projects",
      {
        schema: {
          tags: TAGS,
          summary: "Create a project",
          body: createProjectBodySchema,
          response: {
            201: projectResponseSchema,
            400: errorResponseSchema,
            409: errorResponseSchema,
          },
        },
      },
      async (request, reply) => {
        const project = await handlers.create(request.body);
        const collectionPath = request.url.split("?")[0] ?? request.url;
        return reply
          .code(201)
          .header("location", `${collectionPath}/${project.id}`)
          .send(project);
      },
    );

    app.get(
      "/projects",
      {
        schema: {
          tags: TAGS,
          summary: "List projects, newest first",
          description:
            "Cursor pagination. Pass `nextCursor` from a response as `cursor` to read the next page.",
          querystring: listProjectsQuerySchema,
          response: { 200: projectListResponseSchema, 400: errorResponseSchema },
        },
      },
      async (request) => handlers.list(request.query),
    );

    app.get(
      "/projects/:id",
      {
        schema: {
          tags: TAGS,
          summary: "Get a project",
          params: projectIdParamsSchema,
          response: {
            200: projectResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      async (request) => handlers.get(request.params.id),
    );

    app.patch(
      "/projects/:id",
      {
        schema: {
          tags: TAGS,
          summary: "Update a project",
          params: projectIdParamsSchema,
          body: updateProjectBodySchema,
          response: {
            200: projectResponseSchema,
            400: errorResponseSchema,
            404: errorResponseSchema,
            409: errorResponseSchema,
          },
        },
      },
      async (request) => handlers.update(request.params.id, request.body),
    );

    app.delete(
      "/projects/:id",
      {
        schema: {
          tags: TAGS,
          summary: "Delete a project",
          params: projectIdParamsSchema,
          response: { 204: z.null(), 400: errorResponseSchema, 404: errorResponseSchema },
        },
      },
      async (request, reply) => {
        await handlers.remove(request.params.id);
        return reply.code(204).send(null);
      },
    );
  };
}
