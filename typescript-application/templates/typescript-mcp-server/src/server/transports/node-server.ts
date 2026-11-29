import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { toNodeHandler } from "@modelcontextprotocol/node";
import type { Logger } from "../../observability/logger";
import type { HttpApp } from "./http";

export interface ListenOptions {
  readonly host: string;
  readonly port: number;
  readonly maxRequestBytes: number;
  readonly logger: Logger;
}

export interface RunningServer {
  readonly server: Server;
  readonly port: number;
  /**
   * Stops accepting connections, aborts in-flight MCP exchanges, and waits up to
   * `graceMs` for sockets to drain before closing the stragglers.
   */
  close(graceMs?: number): Promise<void>;
}

/** Mounts a web-standard app on `node:http`. */
export function listen(app: HttpApp, options: ListenOptions): Promise<RunningServer> {
  const handle = toNodeHandler(app, {
    maxRequestBodySize: options.maxRequestBytes,
    onerror: (error) => options.logger.error({ err: error }, "node adapter error"),
  });
  const server = createServer((req, res) => {
    // The SDK's structural request type predates `exactOptionalPropertyTypes`, so
    // Node's `method?: string | undefined` needs a cast at this one boundary.
    void handle(req as Parameters<typeof handle>[0], res);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, () => {
      server.off("error", reject);
      const { port } = server.address() as AddressInfo;
      options.logger.info({ host: options.host, port }, "mcp http server listening");
      resolve({
        server,
        port,
        async close(graceMs = 10_000) {
          const closed = new Promise<void>((done) =>
            server.close(() => {
              done();
            }),
          );
          const force = setTimeout(() => {
            server.closeAllConnections();
          }, graceMs);
          try {
            await app.close(); // aborts in-flight exchanges, which releases their sockets
            server.closeIdleConnections();
            await closed;
          } finally {
            clearTimeout(force);
          }
        },
      });
    });
  });
}
