import { describe, expect, it, vi } from "vitest";
import type * as ReactQueryModule from "@tanstack/react-query";

/**
 * `getQueryClient` branches on the `isServer` flag that `@tanstack/react-query`
 * exports, so both branches can only be reached by controlling that export. The
 * mock keeps the real implementation and swaps only `isServer`, which each test
 * flips through the hoisted `flags` object below.
 */
const flags = vi.hoisted(() => ({ isServer: false }));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof ReactQueryModule>();
  return {
    ...actual,
    get isServer() {
      return flags.isServer;
    },
  };
});

const QUERY_CLIENT_MODULE = "../../src/lib/query-client";

/**
 * The browser branch memoises its client in module scope, so each test needs a
 * module instance that has not been imported yet.
 */
async function importQueryClient() {
  vi.resetModules();
  return import(QUERY_CLIENT_MODULE);
}

describe("makeQueryClient", () => {
  it("builds a fresh client on every call", async () => {
    const { makeQueryClient } = await importQueryClient();

    const first = makeQueryClient();
    const second = makeQueryClient();

    // Server rendering must never share a cache between requests.
    expect(first).not.toBe(second);
  });

  it("pins the agreed cache defaults", async () => {
    const { makeQueryClient } = await importQueryClient();
    const defaults = makeQueryClient().getDefaultOptions();

    expect(defaults.queries).toMatchObject({
      staleTime: 60_000,
      gcTime: 5 * 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: false,
    });
    expect(defaults.mutations).toMatchObject({ retry: 0 });
  });

  it("dehydrates pending queries as well as finished ones", async () => {
    const { makeQueryClient } = await importQueryClient();
    const client = makeQueryClient();
    const shouldDehydrateQuery = client.getDefaultOptions().dehydrate?.shouldDehydrateQuery;

    const pending = client.getQueryCache().build(client, { queryKey: ["pending"] });
    expect(pending.state.status).toBe("pending");
    expect(shouldDehydrateQuery?.(pending)).toBe(true);

    const resolved = client.getQueryCache().build(client, { queryKey: ["resolved"] });
    resolved.setState({ status: "success", data: { ok: true }, fetchStatus: "idle" });
    expect(shouldDehydrateQuery?.(resolved)).toBe(true);

    const failed = client.getQueryCache().build(client, { queryKey: ["failed"] });
    failed.setState({ status: "error", error: new Error("boom") });
    // Errored queries are left for the browser to retry, not serialised.
    expect(shouldDehydrateQuery?.(failed)).toBe(false);
  });
});

describe("getQueryClient", () => {
  it("returns a new client per call on the server", async () => {
    flags.isServer = true;
    const { getQueryClient } = await importQueryClient();

    const first = getQueryClient();
    const second = getQueryClient();

    // A shared cache would leak one request's data into the next.
    expect(first).not.toBe(second);
  });

  it("memoises the client in the browser", async () => {
    flags.isServer = false;
    const { getQueryClient } = await importQueryClient();

    const first = getQueryClient();
    const second = getQueryClient();

    // Hydration needs one stable cache, otherwise dehydrated state is dropped.
    expect(first).toBe(second);
    expect(first).toBeInstanceOf(Object);
  });

  it("does not hand the browser cache to the server", async () => {
    flags.isServer = false;
    const browserModule = await importQueryClient();
    const browserClient = browserModule.getQueryClient();

    flags.isServer = true;
    const serverClient = browserModule.getQueryClient();

    expect(serverClient).not.toBe(browserClient);
  });
});
