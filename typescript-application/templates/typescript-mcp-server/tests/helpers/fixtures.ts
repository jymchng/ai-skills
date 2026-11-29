import {
  Client,
  InMemoryTransport,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createDependencies, type AppDependencies } from "../../src/bootstrap/dependencies";
import type { NoteRepository } from "../../src/domain/ports";
import { createLogger } from "../../src/observability/logger";
import { createServer } from "../../src/server/create-server";

/** A logger that discards everything. */
export const silentLogger = createLogger("silent");

export const SEED_IDS = {
  welcome: "00000000-0000-4000-8000-000000000001",
  architecture: "00000000-0000-4000-8000-000000000002",
} as const;

export function makeDeps(
  overrides: { repository?: NoteRepository; seed?: boolean; logger?: typeof silentLogger } = {},
): AppDependencies {
  const { logger = silentLogger, ...rest } = overrides;
  return createDependencies(logger, rest);
}

export interface ConnectedClient {
  readonly client: Client;
  close(): Promise<void>;
}

/** 2025-era connection over an in-memory pair: no socket, no process. */
export async function connectInMemory(
  deps: AppDependencies = makeDeps(),
): Promise<ConnectedClient> {
  const server = createServer(deps);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    async close() {
      await client.close();
      await server.close();
    },
  };
}

/** 2026-07-28-era connection: the real `createMcpHandler`, served in process. */
export async function connectModern(deps: AppDependencies = makeDeps()): Promise<ConnectedClient> {
  const handler = createMcpHandler(() => createServer(deps));
  const transport = new StreamableHTTPClientTransport(new URL("http://test.local/mcp"), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  const client = new Client(
    { name: "test-client", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  await client.connect(transport);
  return {
    client,
    async close() {
      await client.close();
      await handler.close();
    },
  };
}

/** Text of the first content block, for assertions on `isError` results. */
export function firstText(result: { content?: unknown }): string {
  const content = result.content as { type: string; text?: string }[] | undefined;
  const block = content?.[0];
  return block?.type === "text" && block.text !== undefined ? block.text : "";
}
