import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const checkMock = vi.hoisted(() => vi.fn());
const webhookUrl = vi.hoisted(() => ({ value: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }),
}));
vi.mock("@/server/rate-limit", () => ({ contactLimiter: { check: checkMock } }));
vi.mock("@/lib/env", () => ({
  env: {
    get CONTACT_WEBHOOK_URL() {
      return webhookUrl.value;
    },
  },
}));

import { submitContact } from "@/server/actions/contact";
import { INITIAL_CONTACT_STATE } from "@/lib/schemas/contact";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

const good = {
  name: "Ada",
  email: "ada@example.com",
  message: "A long enough message.",
  website: "",
};

describe("submitContact", () => {
  beforeEach(() => {
    checkMock.mockReturnValue({ success: true, retryAfter: 0 });
    webhookUrl.value = undefined;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("pretends success for a filled honeypot and does not deliver", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    webhookUrl.value = "https://hooks.example/x";
    const state = await submitContact(INITIAL_CONTACT_STATE, form({ ...good, website: "spam" }));
    expect(state.status).toBe("success");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(checkMock).not.toHaveBeenCalled();
  });

  it("blocks when the rate limit is exceeded, keyed by the first forwarded IP", async () => {
    checkMock.mockReturnValue({ success: false, retryAfter: 120 });
    const state = await submitContact(INITIAL_CONTACT_STATE, form(good));
    expect(state.status).toBe("error");
    expect(checkMock).toHaveBeenCalledWith("203.0.113.9");
  });

  it("returns field errors for invalid input", async () => {
    const state = await submitContact(
      INITIAL_CONTACT_STATE,
      form({ ...good, email: "bad", name: "" }),
    );
    expect(state.status).toBe("error");
    expect(state.fieldErrors?.email).toBeTruthy();
    expect(state.fieldErrors?.name).toBeTruthy();
  });

  it("falls back to a mailto link when no webhook is configured", async () => {
    const state = await submitContact(INITIAL_CONTACT_STATE, form(good));
    expect(state.status).toBe("fallback");
    expect(state.mailto).toMatch(/^mailto:support@example\.com\?subject=/);
  });

  it("POSTs JSON to the webhook and reports success", async () => {
    webhookUrl.value = "https://hooks.example/x";
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    const state = await submitContact(INITIAL_CONTACT_STATE, form(good));
    expect(state.status).toBe("success");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://hooks.example/x");
    expect(JSON.parse(init.body as string)).toMatchObject({
      name: "Ada",
      email: "ada@example.com",
    });
  });

  it("reports an error when the webhook fails", async () => {
    webhookUrl.value = "https://hooks.example/x";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }));
    const state = await submitContact(INITIAL_CONTACT_STATE, form(good));
    expect(state.status).toBe("error");
  });
});
