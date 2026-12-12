import assert from "node:assert/strict";
import test from "node:test";

import {
  ConfigError,
  isAllowedRedirect,
  normaliseOrigin,
  parseAllowedOrigins,
  readConfig,
} from "../config.mjs";
import {
  GOOGLE_ISSUER,
  PROVIDERS,
  authorizeUrl,
  decodeJwtPayload,
  idTokenProblem,
  mintState,
} from "../oauth.mjs";
import { hashToken, mintToken, safeEqual } from "../sessions.mjs";

test("an origin is a bare origin, not a URL with a path", () => {
  assert.equal(normaliseOrigin("https://App.Example.com/"), "https://app.example.com");
  assert.equal(normaliseOrigin("https://app.example.com/path"), null);
  assert.equal(normaliseOrigin("https://app.example.com/?q=1"), null);
  assert.equal(normaliseOrigin("ftp://app.example.com"), null);
  assert.equal(normaliseOrigin("not a url"), null);
});

test("allowed origins are normalised and deduplicated", () => {
  assert.deepEqual(
    parseAllowedOrigins("https://a.test/, https://A.test, http://localhost:5173"),
    ["https://a.test", "http://localhost:5173"],
  );
  assert.deepEqual(parseAllowedOrigins(undefined), []);
});

test("a redirect target is compared by origin, not by prefix", () => {
  const allowed = ["https://larpable.netlify.app"];
  assert.equal(isAllowedRedirect("https://larpable.netlify.app/?x=1", allowed), true);
  // The whole bug class: a prefix check accepts this.
  assert.equal(isAllowedRedirect("https://larpable.netlify.app.evil.test", allowed), false);
  assert.equal(isAllowedRedirect("https://evil.test/larpable.netlify.app", allowed), false);
  assert.equal(isAllowedRedirect("javascript:alert(1)", allowed), false);
});

test("config refuses to start without an origin allowlist", () => {
  assert.throws(
    () => readConfig({ AUTH_PUBLIC_URL: "http://localhost:8080" }),
    ConfigError,
  );
});

test("config refuses half a Google client", () => {
  assert.throws(
    () =>
      readConfig({
        AUTH_PUBLIC_URL: "http://localhost:8080",
        AUTH_ALLOWED_ORIGINS: "http://localhost:5173",
        GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com",
      }),
    /must be set together/,
  );
});

test("config without a Google client is a state, not an error", () => {
  const config = readConfig({
    AUTH_PUBLIC_URL: "http://localhost:8080",
    AUTH_ALLOWED_ORIGINS: "http://localhost:5173",
  });
  assert.equal(config.google, null);
});

test("the authorization URL carries every required parameter", () => {
  const url = new URL(
    authorizeUrl(
      PROVIDERS.google,
      { clientId: "client.apps.googleusercontent.com", redirectUri: "https://auth.test/auth/google/callback" },
      "state-value",
    ),
  );
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.equal(url.searchParams.get("state"), "state-value");
  assert.equal(url.searchParams.get("access_type"), "online");
  assert.equal(url.searchParams.get("prompt"), "select_account");
});

test("email_verified fails closed for anything but true", () => {
  for (const value of ["true", 1, undefined, null, false]) {
    const identity = PROVIDERS.google.identity({ sub: "s", email: "a@b.test", email_verified: value });
    assert.equal(identity.emailVerified, false, `email_verified=${String(value)}`);
  }
  assert.equal(
    PROVIDERS.google.identity({ sub: "s", email: "a@b.test", email_verified: true }).emailVerified,
    true,
  );
});

test("identity never trusts a non-string subject or email", () => {
  assert.deepEqual(PROVIDERS.google.identity({ sub: 42, email: null }), {
    subject: "",
    email: "",
    emailVerified: false,
    name: null,
    picture: null,
  });
});

function jwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "RS256" })}.${encode(payload)}.signature`;
}

test("id_token issuer and audience are both checked", () => {
  const clientId = "client.apps.googleusercontent.com";
  const expected = { clientId, issuer: GOOGLE_ISSUER };
  assert.equal(idTokenProblem(null, expected), "id_token is not a JWT");
  assert.equal(
    idTokenProblem(decodeJwtPayload(jwt({ iss: GOOGLE_ISSUER, aud: clientId, exp: 9e9 })), expected),
    null,
  );
  assert.match(
    idTokenProblem(decodeJwtPayload(jwt({ iss: "https://evil.test", aud: clientId })), expected),
    /issuer/,
  );
  assert.match(
    idTokenProblem(decodeJwtPayload(jwt({ iss: GOOGLE_ISSUER, aud: "another-client" })), expected),
    /another client/,
  );
  assert.match(
    idTokenProblem(decodeJwtPayload(jwt({ iss: GOOGLE_ISSUER, aud: clientId, exp: 1 })), expected),
    /expired/,
  );
  assert.equal(idTokenProblem(decodeJwtPayload(jwt({ iss: GOOGLE_ISSUER, aud: [clientId] })), expected), null);
});

test("state is unguessable and fresh", () => {
  const values = new Set(Array.from({ length: 200 }, () => mintState()));
  assert.equal(values.size, 200);
  for (const value of values) assert.equal(value.length, 32);
});

test("session tokens are stored as hashes, never as themselves", () => {
  const token = mintToken();
  assert.equal(token.length, 43);
  assert.notEqual(hashToken(token), token);
  assert.equal(hashToken(token), hashToken(token));
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false);
});
