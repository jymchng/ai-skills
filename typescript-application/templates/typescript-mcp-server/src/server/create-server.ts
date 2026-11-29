import { McpServer } from "@modelcontextprotocol/server";
import type { AppDependencies } from "../bootstrap/dependencies";
import { registerPrompts } from "./prompts";
import { registerResources } from "./resources";
import { registerTools } from "./tools";

/**
 * Builds a fully registered server. Both transports call this one factory, so
 * stdio and HTTP expose exactly the same capabilities.
 *
 * Over HTTP the factory runs once per request, so it must stay cheap and free of
 * side effects: create pools and caches once (in `AppDependencies`) and close over
 * them here.
 */
export function createServer(deps: AppDependencies): McpServer {
  const server = new McpServer(
    { name: deps.info.name, version: deps.info.version },
    {
      instructions:
        "A small notes service. Use search_notes to find notes, get_note to read one, and " +
        "create_note / delete_note to change data. Tool results marked isError explain how to recover.",
      // Per-call ceiling on elements in `arguments`, on top of the transport's body-size limit.
      maxToolInputElements: 1_000,
    },
  );
  registerTools(server, deps);
  registerResources(server, deps);
  registerPrompts(server, deps);
  return server;
}
