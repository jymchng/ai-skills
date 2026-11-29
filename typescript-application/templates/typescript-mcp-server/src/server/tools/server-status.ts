import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { guarded, structured } from "../errors";

const OutputSchema = z.object({
  status: z.literal("ok"),
  name: z.string(),
  version: z.string(),
  uptimeSeconds: z.number().int().nonnegative(),
  noteCount: z.number().int().nonnegative(),
});

export function registerServerStatusTool(server: McpServer, deps: AppDependencies): void {
  server.registerTool(
    "server_status",
    {
      title: "Server status",
      description:
        "Check that the server is up and report its name, version, uptime and how many notes it " +
        "holds. Call it first as a liveness check. Takes no arguments. Read-only: it has no side effects.",
      outputSchema: OutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    () =>
      guarded("server_status", deps.logger, async () => {
        const uptimeMs = deps.clock.now().getTime() - deps.startedAt.getTime();
        return structured({
          status: "ok" as const,
          name: deps.info.name,
          version: deps.info.version,
          uptimeSeconds: Math.max(0, Math.floor(uptimeMs / 1000)),
          noteCount: await deps.noteService.count(),
        });
      }),
  );
}
