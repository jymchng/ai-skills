import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { NOTE_LIMITS } from "../../domain/note";
import { guarded, structured } from "../errors";
import { decodeCursor, encodeCursor } from "../pagination";
import { NoteSummarySchema, TagSchema, toSummary } from "../schemas";

const InputSchema = z.strictObject({
  query: z
    .string()
    .max(NOTE_LIMITS.searchTextMax)
    .optional()
    .describe("Case-insensitive text to find in a note's title or body. Omit to list every note."),
  tag: TagSchema.optional().describe("Only return notes carrying this tag."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(NOTE_LIMITS.pageSizeMax)
    .optional()
    .describe(
      `Page size, 1-${NOTE_LIMITS.pageSizeMax}. Defaults to ${NOTE_LIMITS.pageSizeDefault}.`,
    ),
  cursor: z
    .string()
    .max(64)
    .optional()
    .describe("The nextCursor of a previous page. Omit for the first page."),
});

const OutputSchema = z.object({
  notes: z.array(NoteSummarySchema),
  nextCursor: z.string().optional(),
});

export function registerSearchNotesTool(server: McpServer, deps: AppDependencies): void {
  server.registerTool(
    "search_notes",
    {
      title: "Search notes",
      description:
        "Find notes by text and/or tag, newest first, and return their summaries (not bodies). " +
        "Use get_note to read one in full. Results are paginated: if nextCursor is present, pass " +
        "it back as cursor for the next page. Read-only.",
      inputSchema: InputSchema,
      outputSchema: OutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ query, tag, limit, cursor }) =>
      guarded("search_notes", deps.logger, async () => {
        const page = await deps.noteService.search({
          ...(query === undefined ? {} : { text: query }),
          ...(tag === undefined ? {} : { tag }),
          ...(limit === undefined ? {} : { limit }),
          offset: decodeCursor(cursor),
        });
        return structured({
          notes: page.items.map(toSummary),
          ...(page.nextOffset === undefined ? {} : { nextCursor: encodeCursor(page.nextOffset) }),
        });
      }),
  );
}
