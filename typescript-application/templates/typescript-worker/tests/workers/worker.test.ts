import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

/**
 * These run the real Worker inside the Workers runtime (workerd via Miniflare), with the
 * `compatibility_date` and `vars` from wrangler.jsonc. They exist to catch what the Node-based
 * unit tests cannot: a Node-only API, a missing binding, a runtime behaviour difference.
 */
describe("Worker in the Workers runtime", () => {
  it("serves /health", async () => {
    const response = await exports.default.fetch("http://example.com/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("reads vars from wrangler.jsonc and the secret from the test pool", async () => {
    const response = await exports.default.fetch("http://example.com/ready");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ready", app: "typescript-worker" });
  });

  it("authenticates with crypto.subtle and round-trips a note", async () => {
    const denied = await exports.default.fetch("http://example.com/v1/notes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "no token" }),
    });
    expect(denied.status).toBe(401);

    const created = await exports.default.fetch("http://example.com/v1/notes", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        // Read the token the Worker actually received. A developer's `.dev.vars` (needed for
        // `pnpm dev`) takes precedence over the value `vitest.config.ts` exports, so a literal
        // here would fail on any machine that has one.
        authorization: `Bearer ${env.API_TOKEN}`,
      },
      body: JSON.stringify({ title: "from workerd", body: "hello" }),
    });
    expect(created.status).toBe(201);
    const note = await created.json<{ id: string }>();

    const fetched = await exports.default.fetch(`http://example.com/v1/notes/${note.id}`);
    expect(fetched.status).toBe(200);
  });
});
