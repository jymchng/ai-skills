/**
 * The browser rules, without a DOM or a network.
 *
 * Run with `bun test` (Bun strips the TypeScript) or point your own runner at it after
 * transpiling. Every assertion here is a sentence the user can be shown or a URL the app
 * navigates to, which is why these are pure functions.
 */

import { describe, expect, test } from "bun:test";

import {
  CODE_INVALID_MESSAGE,
  SERVICE_UNREACHABLE_MESSAGE,
  SIGN_IN_REASONS,
  clearSession,
  endSession,
  exchangeCode,
  isAuthSession,
  loadSession,
  parseAuthCallback,
  saveSession,
  sessionIsFresh,
  signInErrorMessage,
  signInUrl,
  stripAuthParams,
  verifySession,
} from "./session.ts";

const AUTH_URL = "https://auth.example.test/";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("the callback query string", () => {
  test("reads a code, and an error wins over a code beside it", () => {
    expect(parseAuthCallback("?auth_code=abc")).toEqual({ code: "abc" });
    expect(parseAuthCallback("?auth_code=abc&auth_error=cancelled")).toEqual({ error: "cancelled" });
    expect(parseAuthCallback("?auth_error=cancelled")).toEqual({ error: "cancelled" });
    expect(parseAuthCallback("?auth_code=")).toBeNull();
    expect(parseAuthCallback("")).toBeNull();
    expect(parseAuthCallback("?surface=workspace")).toBeNull();
  });

  test("stripping the auth parameters keeps every other parameter and its order", () => {
    expect(stripAuthParams("?auth_code=abc&surface=workspace&pane=preview")).toBe(
      "?surface=workspace&pane=preview",
    );
    expect(stripAuthParams("?auth_error=bad_id_token")).toBe("");
    expect(stripAuthParams("")).toBe("");
  });
});

describe("the sign-in URL", () => {
  test("normalises a trailing slash and encodes the return address", () => {
    expect(signInUrl(AUTH_URL, "google", "https://app.test/?a=1&b=2")).toBe(
      "https://auth.example.test/auth/google/start?redirect=https%3A%2F%2Fapp.test%2F%3Fa%3D1%26b%3D2",
    );
  });
});

describe("refusal sentences", () => {
  test("every reason the service can send has a sentence of its own", () => {
    for (const reason of SIGN_IN_REASONS) {
      const message = signInErrorMessage(reason);
      expect(message.length).toBeGreaterThan(20);
      // Each has a sentence of its own; the fallback is the only one that says so.
      expect(message).not.toContain("does not recognise the reason");
    }
  });

  test("an unknown reason repeats the token rather than inventing a cause", () => {
    expect(signInErrorMessage("something_new")).toContain("something_new");
    expect(signInErrorMessage("provider_error")).toContain("Google");
  });
});

describe("storage", () => {
  const session = {
    token: "t".repeat(43),
    expiresAt: Date.now() + 60_000,
    user: { id: "u_1", email: "a@b.test", name: null, picture: null, provider: "google" },
  };

  test("round-trips a session", () => {
    const storage = memoryStorage();
    saveSession(storage, session);
    expect(loadSession(storage)).toEqual(session);
  });

  test("a store that throws reads as nothing, not as a crash", () => {
    const throwing = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
      removeItem() {
        throw new Error("blocked");
      },
    };
    expect(() => saveSession(throwing, session)).not.toThrow();
    expect(loadSession(throwing)).toBeNull();
    expect(() => clearSession(throwing)).not.toThrow();
  });

  test("a corrupted value is not a session", () => {
    const storage = memoryStorage();
    storage.setItem("auth.session.v1", "{not json");
    expect(loadSession(storage)).toBeNull();
    storage.setItem("auth.session.v1", JSON.stringify({ token: "x" }));
    expect(loadSession(storage)).toBeNull();
    expect(isAuthSession(session)).toBe(true);
  });

  test("freshness is about the clock, not the token", () => {
    expect(sessionIsFresh({ ...session, expiresAt: Date.now() + 1000 })).toBe(true);
    expect(sessionIsFresh({ ...session, expiresAt: Date.now() - 1000 })).toBe(false);
  });
});

describe("the exchange", () => {
  test("POSTs the code and returns a session", async () => {
    const calls = [];
    const deps = {
      authUrl: AUTH_URL,
      fetch: async (url, init) => {
        calls.push({ url, init });
        return json({ token: "t".repeat(43), expiresAt: 9e12, user: { id: "u_1", email: "a@b.test", name: null, picture: null, provider: "google" } });
      },
    };
    const outcome = await exchangeCode(deps, "code-1");
    expect(outcome.kind).toBe("session");
    expect(calls[0].url).toBe("https://auth.example.test/auth/session");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(calls[0].init.body)).toEqual({ code: "code-1" });
  });

  test("distinguishes an expired code from an unreachable service", async () => {
    const expired = await exchangeCode(
      { authUrl: AUTH_URL, fetch: async () => json({ error: "code_invalid" }, 400) },
      "code-1",
    );
    expect(expired).toEqual({ kind: "invalid", message: CODE_INVALID_MESSAGE });

    const down = await exchangeCode(
      {
        authUrl: AUTH_URL,
        fetch: async () => {
          throw new Error("offline");
        },
      },
      "code-1",
    );
    expect(down).toEqual({ kind: "failed", message: SERVICE_UNREACHABLE_MESSAGE });

    const empty = await exchangeCode(
      { authUrl: AUTH_URL, fetch: async () => json({}) },
      "code-1",
    );
    expect(empty.kind).toBe("failed");
  });
});

describe("the verify", () => {
  const session = {
    token: "t".repeat(43),
    expiresAt: 9e12,
    user: { id: "u_1", email: "a@b.test", name: null, picture: null, provider: "google" },
  };

  test("401 is a revocation, not a failure", async () => {
    const outcome = await verifySession(
      { authUrl: AUTH_URL, fetch: async () => new Response("", { status: 401 }) },
      session,
    );
    expect(outcome).toEqual({ kind: "revoked" });
  });

  test("a network error is 'could not tell', never 'signed out'", async () => {
    const outcome = await verifySession(
      {
        authUrl: AUTH_URL,
        fetch: async () => {
          throw new Error("offline");
        },
      },
      session,
    );
    expect(outcome).toEqual({ kind: "failed", message: SERVICE_UNREACHABLE_MESSAGE });
  });

  test("a valid response refreshes the profile but keeps the issued token", async () => {
    const outcome = await verifySession(
      {
        authUrl: AUTH_URL,
        fetch: async () =>
          json({ user: { id: "u_1", email: "new@b.test", name: "New", picture: null, provider: "google" } }),
      },
      session,
    );
    expect(outcome.kind).toBe("valid");
    if (outcome.kind === "valid") {
      expect(outcome.session.user.email).toBe("new@b.test");
      expect(outcome.session.token).toBe(session.token);
      expect(outcome.session.expiresAt).toBe(session.expiresAt);
    }
  });

  test("logout resolves even when the service cannot be reached", async () => {
    await expect(
      endSession(
        {
          authUrl: AUTH_URL,
          fetch: async () => {
            throw new Error("offline");
          },
        },
        "token",
      ),
    ).resolves.toBeUndefined();
  });
});
