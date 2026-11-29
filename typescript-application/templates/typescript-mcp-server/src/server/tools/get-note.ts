import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { guarded, structured } from "../errors";
import { NoteIdSchema, NoteSchema, toView } from "../schemas";

const InputSchema = z.strictObject({
  id: NoteIdSchema.describe("The note's UUID, as returned by search_notes."),
});

export function registerGetNoteTool(server: McpServer, deps: AppDependencies): void {
  server.registerTool(
    "get_note",
    {
      title: "Get a note",
      description:
        "Read one note in full, including its body, by id. If the id does not exist the result is " +
        "an error you can recover from by calling search_notes. Read-only.",
      inputSchema: InputSchema,
      outputSchema: NoteSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ id }) =>
      guarded("get_note", deps.logger, async () =>
        structured(toView(await deps.noteService.get(id))),
      ),
  );
}
