/**
 * Session tokens: mint, prove, revoke.
 *
 * THE TOKEN IS A SECRET THE STORE NEVER HOLDS
 * -------------------------------------------
 * A session row's key is `sha256(token)` in hex, never the token. The token is handed to the
 * browser once and exists nowhere server-side, so a database dump is a list of expired rows
 * rather than a set of live credentials. The same consequence as a password hash follows: a
 * token cannot be recovered, only replaced.
 *
 * WHY OPAQUE TOKENS AND NOT A JWT
 * -------------------------------
 * A JWT lets clients verify without calling the service, at the cost of revocation: a stolen
 * token stays valid until it expires, and "sign out everywhere" needs a blocklist that has to be
 * consulted anyway. A lookup per request buys exact revocation and leaks nothing by decoding.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** 32 bytes of CSPRNG output, base64url: 43 characters, URL- and header-safe. */
export function mintToken() {
  return randomBytes(32).toString("base64url");
}

/** @param {string} token @returns {string} hex sha256 */
export function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** An opaque user id: `u_` plus 64 bits of randomness. Never the email, never the provider sub. */
export function mintUserId() {
  return `u_${randomBytes(8).toString("hex")}`;
}

/**
 * Constant-time comparison for anything compared against user input.
 *
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function safeEqual(a, b) {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Create a session and return the token to hand the browser. Only the hash is stored.
 *
 * @param {import("./store.mjs").Store} store
 * @param {{ userId: string, ttlMs: number, userAgent?: string | null, now?: number }} options
 * @returns {{ token: string, expiresAt: number }}
 */
export function createSession(store, { userId, ttlMs, userAgent = null, now = Date.now() }) {
  const token = mintToken();
  const expiresAt = now + ttlMs;
  store.sessions.set(hashToken(token), {
    userId,
    createdAt: now,
    expiresAt,
    revokedAt: null,
    userAgent: userAgent === null ? null : userAgent.slice(0, 512),
  });
  return { token, expiresAt };
}

/**
 * Resolve a token to its user, or null. The single check behind every protected request.
 *
 * @param {import("./store.mjs").Store} store
 * @param {string} token
 * @param {number} [now]
 * @returns {null | { id: string, email: string, emailVerified: boolean, name: string | null, picture: string | null, provider: string, sessionExpiresAt: number }}
 */
export function resolveSession(store, token, now = Date.now()) {
  if (typeof token !== "string" || token.length < 20) return null;
  const session = store.sessions.get(hashToken(token));
  if (session === undefined) return null;
  if (session.revokedAt !== null || session.expiresAt <= now) return null;
  const user = store.users.get(session.userId);
  if (user === undefined) return null;
  // This is the one moment the service knows the user is active; recording it here avoids a
  // second round trip while the user waits.
  user.lastSeenAt = now;
  return {
    id: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
    name: user.name,
    picture: user.picture,
    provider: user.provider,
    sessionExpiresAt: session.expiresAt,
  };
}

/**
 * Revoke a session. Returns whether one was revoked; an unknown token is not an error, because
 * saying "unknown token" would confirm a token exists.
 *
 * @param {import("./store.mjs").Store} store
 * @param {string} token
 * @param {number} [now]
 * @returns {boolean}
 */
export function revokeSession(store, token, now = Date.now()) {
  if (typeof token !== "string" || token.length === 0) return false;
  const session = store.sessions.get(hashToken(token));
  if (session === undefined || session.revokedAt !== null) return false;
  session.revokedAt = now;
  return true;
}

/**
 * Revoke every live session for a user — "sign out everywhere".
 *
 * @param {import("./store.mjs").Store} store
 * @param {string} userId
 * @param {number} [now]
 * @returns {number}
 */
export function revokeAllSessions(store, userId, now = Date.now()) {
  let count = 0;
  for (const session of store.sessions.values()) {
    if (session.userId === userId && session.revokedAt === null) {
      session.revokedAt = now;
      count += 1;
    }
  }
  return count;
}
