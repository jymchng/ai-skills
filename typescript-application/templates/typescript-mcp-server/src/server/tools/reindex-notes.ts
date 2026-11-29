import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { guarded, structured } from "../errors";

const InputSchema = z.strictObject({
  delayMs: z
    .number()
    .int()
    .min(0)
    .max(1000)
    .optional()
    .describe("Simulated work per note in milliseconds, 0-1000. Defaults to 0."),
});

const OutputSchema = z.object({
  indexed: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  cancelled: z.boolean(),
});

/**
 * Shows the long-running-operation contract: progress notifications for clients
 * that ask for them, and prompt exit when the request is cancelled.
 */
export function registerReindexNotesTool(server: McpServer, deps: AppDependencies): void {
  server.registerTool(
    "reindex_notes",
    {
      title: "Rebuild the search index",
      description:
        "Walk every note and rebuild the search index, reporting progress. It stops early when the " +
        "request is cancelled and says how far it got. Safe to repeat. Does not change any note.",
      inputSchema: InputSchema,
      outputSchema: OutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ delayMs }, ctx) =>
      guarded("reindex_notes", deps.logger, async () => {
        const progressToken = ctx.mcpReq._meta?.progressToken;
        const result = await deps.noteService.reindex({
          delayMs: delayMs ?? 0,
          signal: ctx.mcpReq.signal,
          onProgress: async (done, total) => {
            if (progressToken === undefined) return;
            await ctx.mcpReq.notify({
              method: "notifications/progress",
              params: {
                progressToken,
                progress: done,
                total,
                message: `Indexed ${done} of ${total}`,
              },
            });
          },
        });
        return structured(result);
      }),
  );
}
