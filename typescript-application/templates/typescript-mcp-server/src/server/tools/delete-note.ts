import { requireScopes, type McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { guarded, structured } from "../errors";
import { NoteIdSchema } from "../schemas";
import { WRITE_SCOPE } from "./create-note";

const InputSchema = z.strictObject({
  id: NoteIdSchema.describe("The UUID of the note to delete."),
});
const OutputSchema = z.object({ deleted: z.literal(true), id: z.uuid() });

export function registerDeleteNoteTool(server: McpServer, deps: AppDependencies): void {
  server.registerTool(
    "delete_note",
    {
      title: "Delete a note",
      description:
        "Permanently delete one note by id. This cannot be undone, so confirm with the user before " +
        "calling it. Deleting an id that does not exist is reported as an error. Requires the " +
        "notes:write scope on authenticated HTTP deployments.",
      inputSchema: InputSchema,
      outputSchema: OutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      scopeChallenge: requireScopes(WRITE_SCOPE),
    },
    ({ id }) =>
      guarded("delete_note", deps.logger, async () => {
        await deps.noteService.remove(id);
        deps.logger.info({ noteId: id }, "note deleted");
        return structured({ deleted: true as const, id });
      }),
  );
}
