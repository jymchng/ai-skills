import type { McpServer } from "@modelcontextprotocol/server";
import type { AppDependencies } from "../../bootstrap/dependencies";
import { registerCreateNoteTool } from "./create-note";
import { registerDeleteNoteTool } from "./delete-note";
import { registerGetNoteTool } from "./get-note";
import { registerReindexNotesTool } from "./reindex-notes";
import { registerSearchNotesTool } from "./search-notes";
import { registerServerStatusTool } from "./server-status";

export function registerTools(server: McpServer, deps: AppDependencies): void {
  registerServerStatusTool(server, deps);
  registerSearchNotesTool(server, deps);
  registerGetNoteTool(server, deps);
  registerCreateNoteTool(server, deps);
  registerDeleteNoteTool(server, deps);
  registerReindexNotesTool(server, deps);
}
