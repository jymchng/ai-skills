/**
 * Provider descriptors and the provider-facing half of an authorization-code flow.
 *
 * Google is the only entry below, deliberately: everything provider-specific is a descriptor,
 * and everything hard (state, the exchange, the session mint) is shared. Adding GitHub is one
 * more entry, not a rewrite.
 *
 * The rules encoded here are the ones that are easy to get subtly wrong:
 *
 * 1. `state` is minted per authorization request and consumed exactly once.
 * 2. The code is exchanged server-to-server with the client secret; the provider's error body
 *    never reaches the browser.
 * 3. `id_token` `iss` and `aud` are cross-checked before anything is trusted. It is decoded
 *    without signature verification, and its claims are never used as identity — the identity
 *    comes from the userinfo endpoint over TLS.
 * 4. `email_verified` must be the boolean `true`. `"true"`, `1`, absent and null all fail closed.
 *
 * No dependencies outside `node:crypto`, so the template runs anywhere.
 */

import { randomBytes } from "node:crypto";

/** Google's issuer. A constant, so a configuration mistake cannot widen it. */
export const GOOGLE_ISSUER = "https://accounts.google.com";

/**
 * Where each provider sends you, and how to read its answer.
 *
 * @typedef {object} ProviderDescriptor
 * @property {string} label
 * @property {string} authorizeUrl
 * @property {string} tokenUrl
 * @property {string} userinfoUrl
 * @property {string} scope
 * @property {string} issuer
 * @property {Record<string, string>} authorizeParams
 * @property {(profile: Record<string, unknown>) => Identity} identity
 *
 * @typedef {object} Identity
 * @property {string} subject
 * @property {string} email
 * @property {boolean} emailVerified
 * @property {string | null} name
 * @property {string | null} picture
 */

/** @type {Record<string, ProviderDescriptor>} */
export const PROVIDERS = {
  google: {
    label: "Google",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userinfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    scope: "openid email profile",
    issuer: GOOGLE_ISSUER,
    // `access_type=online` means no refresh token is issued: this flow signs a person in, it
    // does not hold a durable grant to act as them later. `prompt=select_account` is what makes
    // a shared browser offer the account chooser instead of silently reusing the last account.
    authorizeParams: { access_type: "online", prompt: "select_account" },
    identity(profile) {
      const email = typeof profile.email === "string" ? profile.email : "";
      return {
        subject: typeof profile.sub === "string" ? profile.sub : "",
        email,
        // Google sends a real boolean. Anything other than `true` is "no".
        emailVerified: profile.email_verified === true,
        name: typeof profile.name === "string" ? profile.name : null,
        picture: typeof profile.picture === "string" ? profile.picture : null,
      };
    },
  },
};

/** 24 bytes → 32 base64url characters. Guessing one is not the threat model; replay is. */
export function mintState() {
  return randomBytes(24).toString("base64url");
}

/** The one-time code handed back to the app. Short, single use, 60 seconds. */
export function mintCode() {
  return randomBytes(24).toString("base64url");
}

/**
 * Build the provider's authorization URL.
 *
 * @param {ProviderDescriptor} descriptor
 * @param {{ clientId: string, redirectUri: string }} client
 * @param {string} state
 * @returns {string}
 */
export function authorizeUrl(descriptor, { clientId, redirectUri }, state) {
  const url = new URL(descriptor.authorizeUrl);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", descriptor.scope);
  url.searchParams.set("state", state);
  for (const [name, value] of Object.entries(descriptor.authorizeParams)) {
    url.searchParams.set(name, value);
  }
  return url.toString();
}

/**
 * Exchange an authorization code for tokens, server to server.
 *
 * The provider's own error text is useful to an operator and must not reach the browser: it can
 * echo the redirect URI and, on some providers, part of the client secret. Only a short reason
 * leaves this function.
 *
 * @param {ProviderDescriptor} descriptor
 * @param {{ clientId: string, clientSecret: string, redirectUri: string, code: string }} options
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ accessToken: string, idToken: string | null }>}
 */
export async function exchangeCode(
  descriptor,
  { clientId, clientSecret, redirectUri, code },
  fetchImpl = fetch,
) {
  const response = await fetchImpl(descriptor.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null || typeof body.access_token !== "string") {
    const reason = body && typeof body.error === "string" ? body.error : `HTTP ${response.status}`;
    throw new Error(`token exchange failed: ${reason}`);
  }
  return {
    accessToken: body.access_token,
    idToken: typeof body.id_token === "string" ? body.id_token : null,
  };
}

/**
 * Decode a JWT payload *without verifying it*, for the `aud`/`iss` cross-check only.
 *
 * This is not a substitute for verification and must never be the source of identity. It exists
 * so a token minted for another client, or by another issuer, is noticed before the profile is
 * trusted. Signature verification is omitted knowingly: this code did not sign the token, and
 * identity comes from the userinfo endpoint instead.
 *
 * @param {string} token
 * @returns {Record<string, unknown> | null}
 */
export function decodeJwtPayload(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = Buffer.from(
      parts[1].replace(/-/g, "+").replace(/_/g, "/"),
      "base64",
    ).toString("utf8");
    const parsed = JSON.parse(payload);
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Why the id_token is unacceptable, or null when it is fine.
 *
 * @param {Record<string, unknown> | null} claims
 * @param {{ clientId: string, issuer: string }} expected
 * @returns {string | null}
 */
export function idTokenProblem(claims, { clientId, issuer }) {
  if (claims === null) return "id_token is not a JWT";
  if (claims.iss !== issuer) return `id_token issuer is ${String(claims.iss)}, expected ${issuer}`;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(clientId)) return "id_token was issued for another client";
  if (typeof claims.exp === "number" && claims.exp * 1000 < Date.now()) {
    return "id_token has expired";
  }
  return null;
}

/**
 * Fetch the signed-in user's profile with the access token.
 *
 * @param {ProviderDescriptor} descriptor
 * @param {string} accessToken
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Record<string, unknown>>}
 */
export async function fetchProfile(descriptor, accessToken, fetchImpl = fetch) {
  const response = await fetchImpl(descriptor.userinfoUrl, {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
  });
  if (!response.ok) throw new Error(`userinfo failed: HTTP ${response.status}`);
  const body = await response.json();
  if (typeof body !== "object" || body === null) throw new Error("userinfo returned no object");
  return body;
}
