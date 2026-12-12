/**
 * The small amount of state the flow needs, in memory.
 *
 * THIS IS A TEMPLATE STORE, NOT A PRODUCTION ONE
 * ----------------------------------------------
 * It exists so the flow runs with no database and its tests need no network. A real deployment
 * replaces it with four tables whose key operations are conditional updates:
 *
 *   login_states(state, app_redirect, provider, expires_at, consumed_at)
 *   login_codes(code, user_id, expires_at, consumed_at)
 *   users(id, email, email_verified, name, picture, provider, provider_sub)  unique(provider, provider_sub)
 *   sessions(id /* sha256(token) *\/, user_id, expires_at, revoked_at, user_agent)
 *
 * Every consume below is modelled on `UPDATE ... WHERE consumed_at IS NULL RETURNING`, because
 * the guarantee is atomicity: two concurrent callbacks must not both find the same row. An
 * in-memory equivalent is a single synchronous read-and-delete, which JavaScript gives for free.
 * See `references/security.md` for the SQL.
 */

/**
 * @typedef {object} Store
 * @property {Map<string, User>} users
 * @property {Map<string, Session>} sessions
 * @property {Map<string, LoginState>} loginStates
 * @property {Map<string, LoginCode>} loginCodes
 */

/**
 * @typedef {object} User
 * @property {string} id
 * @property {string} email
 * @property {boolean} emailVerified
 * @property {string | null} name
 * @property {string | null} picture
 * @property {string} provider
 * @property {string} providerSub
 * @property {number} createdAt
 * @property {number} lastSeenAt
 *
 * @typedef {object} Session
 * @property {string} userId
 * @property {number} createdAt
 * @property {number} expiresAt
 * @property {number | null} revokedAt
 * @property {string | null} userAgent
 *
 * @typedef {object} LoginState
 * @property {string} appRedirect
 * @property {string} provider
 * @property {number} createdAt
 * @property {number} expiresAt
 * @property {number | null} consumedAt
 *
 * @typedef {object} LoginCode
 * @property {string} userId
 * @property {number} createdAt
 * @property {number} expiresAt
 * @property {number | null} consumedAt
 */

/** @returns {Store} */
export function createStore() {
  return {
    users: new Map(),
    sessions: new Map(),
    loginStates: new Map(),
    loginCodes: new Map(),
  };
}

/**
 * Consume a login state exactly once. Returns the stored redirect target, or null when the
 * state is unknown, already consumed, or expired.
 *
 * @param {Store} store
 * @param {string} state
 * @param {number} [now]
 * @returns {LoginState | null}
 */
export function consumeLoginState(store, state, now = Date.now()) {
  const row = store.loginStates.get(state);
  if (row === undefined) return null;
  if (row.consumedAt !== null || row.expiresAt <= now) return null;
  row.consumedAt = now;
  return row;
}

/**
 * Consume a one-time login code exactly once.
 *
 * @param {Store} store
 * @param {string} code
 * @param {number} [now]
 * @returns {LoginCode | null}
 */
export function consumeLoginCode(store, code, now = Date.now()) {
  const row = store.loginCodes.get(code);
  if (row === undefined) return null;
  if (row.consumedAt !== null || row.expiresAt <= now) return null;
  row.consumedAt = now;
  return row;
}

/**
 * Upsert a user keyed on `(provider, provider_sub)`.
 *
 * The provider's stable subject is the identity, never the email: email addresses are reassigned,
 * and a subject id is not. One person may hold rows for several providers.
 *
 * @param {Store} store
 * @param {{ id: string, provider: string, subject: string, email: string, name: string | null, picture: string | null }} identity
 * @param {number} [now]
 * @returns {User}
 */
export function upsertUser(store, { id, provider, subject, email, name, picture }, now = Date.now()) {
  for (const user of store.users.values()) {
    if (user.provider === provider && user.providerSub === subject) {
      user.email = email.toLowerCase();
      user.name = name;
      user.picture = picture;
      user.emailVerified = true;
      user.lastSeenAt = now;
      return user;
    }
  }
  /** @type {User} */
  const user = {
    id,
    email: email.toLowerCase(),
    emailVerified: true,
    name,
    picture,
    provider,
    providerSub: subject,
    createdAt: now,
    lastSeenAt: now,
  };
  store.users.set(user.id, user);
  return user;
}

/**
 * Drop expired states, codes and sessions. Real deployments run this on a schedule rather than
 * on the request path.
 *
 * @param {Store} store
 * @param {number} [now]
 * @returns {{ states: number, codes: number, sessions: number }}
 */
export function sweep(store, now = Date.now()) {
  let states = 0;
  let codes = 0;
  let sessions = 0;
  for (const [key, row] of store.loginStates) {
    if (row.expiresAt <= now || row.consumedAt !== null) {
      store.loginStates.delete(key);
      states += 1;
    }
  }
  for (const [key, row] of store.loginCodes) {
    if (row.expiresAt <= now || row.consumedAt !== null) {
      store.loginCodes.delete(key);
      codes += 1;
    }
  }
  for (const [key, row] of store.sessions) {
    if (row.expiresAt <= now) {
      store.sessions.delete(key);
      sessions += 1;
    }
  }
  return { states, codes, sessions };
}
