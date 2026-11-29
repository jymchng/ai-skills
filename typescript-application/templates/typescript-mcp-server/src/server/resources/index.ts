import {
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
  ResourceTemplate,
  type McpServer,
} from "@modelcontextprotocol/server";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { DomainError } from "../../domain/errors";
import { NoteIdSchema, toView } from "../schemas";

/**
 * Resources are application-controlled context a client attaches for the model, as
 * opposed to tools, which the model calls. Resource callbacks have no `isError`
 * channel: a bad request is a protocol error addressed to the host application.
 */
export function registerResources(server: McpServer, deps: AppDependencies): void {
  server.registerResource(
    "app-info",
    "app://info",
    {
      title: "Application info",
      description: "Name, version and capabilities of this server.",
      mimeType: "application/json",
    },
    (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify({ ...deps.info, resources: ["app://info", "notes://{id}"] }),
        },
      ],
    }),
  );

  server.registerResource(
    "note",
    new ResourceTemplate("notes://{id}", {
      list: async () => {
        const page = await deps.noteService.search({ limit: 50 });
        return {
          resources: page.items.map((note) => ({
            uri: `notes://${note.id}`,
            name: note.title,
            mimeType: "application/json",
          })),
        };
      },
    }),
    {
      title: "A note",
      description: "One note as JSON, addressed by its UUID.",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      // The template variable is untrusted input. Accepting only a UUID makes
      // `notes://../../etc/passwd`, encoded slashes and query-string tricks
      // unrepresentable rather than "sanitised".
      const id = NoteIdSchema.safeParse(variables["id"]);
      if (!id.success) {
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, "Note ids are UUIDs.");
      }
      try {
        const note = await deps.noteService.get(id.data);
        return {
          contents: [
            { uri: uri.href, mimeType: "application/json", text: JSON.stringify(toView(note)) },
          ],
        };
      } catch (error) {
        if (error instanceof DomainError && error.code === "NOT_FOUND") {
          throw new ResourceNotFoundError(uri.href);
        }
        throw error;
      }
    },
  );
}
