/**
 * The whole round trip over real HTTP, with only the two calls to Google faked.
 *
 * The fakes are the point: everything between the browser and the provider is real — state
 * minting and conditioning, the redirect, the exchange, the id_token cross-check, the userinfo
 * call, the one-time hand-off, the POST swap, the bearer check and the logout.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { createApp } from "../app.mjs";
import { readConfig } from "../config.mjs";
import { createStore } from "../store.mjs";

const CLIENT_ID = "test-client.apps.googleusercontent.com";
const PUBLIC_URL = "http://localhost:8080";
const APP_ORIGIN = "http://localhost:5173";

function jwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "RS256" })}.${encode(payload)}.signature`;
}

/** A fake provider that records what it was asked. */
function fakeGoogle({ emailVerified = true } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url === "https://oauth2.googleapis.com/token") {
      const body = new URLSearchParams(init.body.toString());
      if (body.get("code") !== "good-code") {
        return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
      }
      return new Response(
        JSON.stringify({
          access_token: "access-token",
          id_token: jwt({ iss: "https://accounts.google.com", aud: CLIENT_ID, exp: 9e9 }),
        }),
        { status: 200 },
      );
    }
    if (url === "https://openidconnect.googleapis.com/v1/userinfo") {
      return new Response(
        JSON.stringify({
          sub: "google-subject-1",
          email: "Person@Example.test",
          email_verified: emailVerified,
          name: "A Person",
          picture: "https://example.test/p.png",
        }),
        { status: 200 },
      );
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, calls };
}

async function withServer(options, run) {
  const config = readConfig({
    AUTH_PUBLIC_URL: PUBLIC_URL,
    AUTH_ALLOWED_ORIGINS: APP_ORIGIN,
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: "secret",
  });
  const store = createStore();
  const provider = fakeGoogle(options);
  // Indirection so a test can swap `provider.fetchImpl` after the app is built; `createApp`
  // captures the function once, as a real server would capture its provider client.
  const server = createApp({
    config,
    store,
    fetchImpl: (url, init) => provider.fetchImpl(url, init),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    await run({ base, store, provider, config });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const noRedirect = { redirect: "manual" };

test("the full sign-in round trip issues one usable session", async () => {
  await withServer({}, async ({ base, store, provider }) => {
    const start = await fetch(
      `${base}/auth/google/start?redirect=${encodeURIComponent(`${APP_ORIGIN}/?surface=workspace`)}`,
      noRedirect,
    );
    assert.equal(start.status, 302);
    const authorize = new URL(start.headers.get("location"));
    assert.equal(authorize.origin, "https://accounts.google.com");
    const state = authorize.searchParams.get("state");
    assert.ok(state && state.length > 20);
    assert.equal(authorize.searchParams.get("redirect_uri"), `${PUBLIC_URL}/auth/google/callback`);

    const callback = await fetch(
      `${base}/auth/google/callback?code=good-code&state=${encodeURIComponent(state)}`,
      noRedirect,
    );
    assert.equal(callback.status, 302);
    const handoff = new URL(callback.headers.get("location"));
    assert.equal(handoff.origin, APP_ORIGIN);
    assert.equal(handoff.searchParams.get("surface"), "workspace");
    const authCode = handoff.searchParams.get("auth_code");
    assert.ok(authCode);
    // The session token is nowhere in the redirect.
    assert.equal(callback.headers.get("location").includes("token"), false);

    const exchange = await fetch(`${base}/auth/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: authCode }),
    });
    assert.equal(exchange.status, 200);
    const session = await exchange.json();
    assert.equal(typeof session.token, "string");
    assert.equal(session.user.email, "person@example.test");
    assert.equal(session.user.name, "A Person");
    // Only the hash is stored.
    assert.equal(store.sessions.has(session.token), false);

    const me = await fetch(`${base}/auth/me`, {
      headers: { authorization: `Bearer ${session.token}` },
    });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).user.email, "person@example.test");

    const logout = await fetch(`${base}/auth/logout`, {
      method: "POST",
      headers: { authorization: `Bearer ${session.token}` },
    });
    assert.equal(logout.status, 204);
    const after = await fetch(`${base}/auth/me`, {
      headers: { authorization: `Bearer ${session.token}` },
    });
    assert.equal(after.status, 401);

    // The exchange really went server-to-server, with the secret.
    const tokenCall = provider.calls.find((call) => call.url.includes("oauth2.googleapis.com"));
    const form = new URLSearchParams(tokenCall.init.body.toString());
    assert.equal(form.get("client_secret"), "secret");
    assert.equal(form.get("grant_type"), "authorization_code");
  });
});

test("a replayed code and a replayed state both fail", async () => {
  await withServer({}, async ({ base }) => {
    const start = await fetch(
      `${base}/auth/google/start?redirect=${encodeURIComponent(APP_ORIGIN)}`,
      noRedirect,
    );
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const callback = await fetch(
      `${base}/auth/google/callback?code=good-code&state=${encodeURIComponent(state)}`,
      noRedirect,
    );
    const authCode = new URL(callback.headers.get("location")).searchParams.get("auth_code");

    const first = await fetch(`${base}/auth/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: authCode }),
    });
    assert.equal(first.status, 200);

    const replay = await fetch(`${base}/auth/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: authCode }),
    });
    assert.equal(replay.status, 400);
    assert.equal((await replay.json()).error, "code_invalid");

    // The same state cannot start a second callback.
    const replayedState = await fetch(
      `${base}/auth/google/callback?code=good-code&state=${encodeURIComponent(state)}`,
      noRedirect,
    );
    const refused = new URL(replayedState.headers.get("location"));
    assert.equal(refused.searchParams.get("auth_error"), "unknown_or_expired_state");

    // Nor a token replay.
    const refusedCode = await fetch(`${base}/auth/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "never-issued" }),
    });
    assert.equal(refusedCode.status, 400);
  });
});

test("an unverified email is refused, and no session is minted", async () => {
  await withServer({ emailVerified: false }, async ({ base, store }) => {
    const start = await fetch(
      `${base}/auth/google/start?redirect=${encodeURIComponent(APP_ORIGIN)}`,
      noRedirect,
    );
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const callback = await fetch(
      `${base}/auth/google/callback?code=good-code&state=${encodeURIComponent(state)}`,
      noRedirect,
    );
    assert.equal(callback.status, 302);
    const refused = new URL(callback.headers.get("location"));
    assert.equal(refused.searchParams.get("auth_error"), "email_unverified");
    assert.equal(refused.searchParams.has("auth_code"), false);
    assert.equal(store.sessions.size, 0);
  });
});

test("a callback for another client's token is refused", async () => {
  await withServer({}, async ({ base, provider }) => {
    const original = provider.fetchImpl;
    provider.fetchImpl = async (url, init) => {
      if (url === "https://oauth2.googleapis.com/token") {
        return new Response(
          JSON.stringify({
            access_token: "access-token",
            id_token: jwt({ iss: "https://accounts.google.com", aud: "someone-else", exp: 9e9 }),
          }),
          { status: 200 },
        );
      }
      return original(url, init);
    };
    const start = await fetch(
      `${base}/auth/google/start?redirect=${encodeURIComponent(APP_ORIGIN)}`,
      noRedirect,
    );
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const callback = await fetch(
      `${base}/auth/google/callback?code=good-code&state=${encodeURIComponent(state)}`,
      noRedirect,
    );
    const refused = new URL(callback.headers.get("location"));
    assert.equal(refused.searchParams.get("auth_error"), "bad_id_token");
  });
});

test("a disallowed redirect target is refused before any state is stored", async () => {
  await withServer({}, async ({ base, store }) => {
    const response = await fetch(
      `${base}/auth/google/start?redirect=${encodeURIComponent("https://evil.test")}`,
      noRedirect,
    );
    assert.equal(response.status, 400);
    assert.equal(store.loginStates.size, 0);
  });
});

test("CORS answers only allowlisted origins, and never a wildcard", async () => {
  await withServer({}, async ({ base }) => {
    const allowed = await fetch(`${base}/auth/providers`, { headers: { origin: APP_ORIGIN } });
    assert.equal(allowed.headers.get("access-control-allow-origin"), APP_ORIGIN);
    assert.equal(allowed.headers.get("vary"), "Origin");

    const denied = await fetch(`${base}/auth/providers`, { headers: { origin: "https://evil.test" } });
    assert.equal(denied.headers.get("access-control-allow-origin"), null);

    const preflight = await fetch(`${base}/auth/session`, {
      method: "OPTIONS",
      headers: { origin: "https://evil.test", "access-control-request-method": "POST" },
      ...noRedirect,
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), null);
  });
});

test("the bearer header is the only credential accepted", async () => {
  await withServer({}, async ({ base }) => {
    const withCookie = await fetch(`${base}/auth/me`, {
      headers: { cookie: "token=guessed" },
    });
    assert.equal(withCookie.status, 401);
    const wrongScheme = await fetch(`${base}/auth/me`, {
      headers: { authorization: "Basic Zm9vOmJhcg==" },
    });
    assert.equal(wrongScheme.status, 401);
  });
});

test("health reports whether Google is configured", async () => {
  await withServer({}, async ({ base }) => {
    const body = await (await fetch(`${base}/health`)).json();
    assert.equal(body.google, "configured");
    assert.deepEqual(body.allowedOrigins, [APP_ORIGIN]);
    const root = await (await fetch(`${base}/`)).json();
    assert.equal(root.google, "configured");
  });
});
