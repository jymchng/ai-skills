import { requireScopes, type McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { NOTE_LIMITS } from "../../domain/note";
import { guarded, structured } from "../errors";
import { NoteSchema, TagSchema, toView } from "../schemas";

/** Scope a caller must hold to change data (enforced when the HTTP gate authenticated them). */
export const WRITE_SCOPE = "notes:write";

const InputSchema = z.strictObject({
  title: z.string().min(1).max(NOTE_LIMITS.titleMax).describe("Short title, 1-120 characters."),
  body: z.string().max(NOTE_LIMITS.bodyMax).describe("Note text, up to 10 000 characters."),
  tags: z
    .array(TagSchema)
    .max(NOTE_LIMITS.tagsMax)
    .optional()
    .describe("Up to 10 tags used to find the note later."),
});

export function registerCreateNoteTool(server: McpServer, deps: AppDependencies): void {
  server.registerTool(
    "create_note",
    {
      title: "Create a note",
      description:
        "Save a new note and return it with its generated id. Not idempotent: calling it twice " +
        "creates two notes, so do not retry after a success. Requires the notes:write scope on " +
        "authenticated HTTP deployments.",
      inputSchema: InputSchema,
      outputSchema: NoteSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      scopeChallenge: requireScopes(WRITE_SCOPE),
    },
    ({ title, body, tags }) =>
      guarded("create_note", deps.logger, async () => {
        const note = await deps.noteService.create({ title, body, tags: tags ?? [] });
        deps.logger.info({ noteId: note.id }, "note created");
        return structured(toView(note));
      }),
  );
}
