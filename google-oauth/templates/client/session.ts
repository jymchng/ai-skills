/**
 * The browser half of the sign-in: rules in pure functions, effects behind them.
 *
 * Everything here is a pure function or a `fetch` wrapper that takes its dependencies as
 * arguments, so every sentence the user can be shown and every URL the app navigates to is
 * testable without a DOM. The React hook (`use-auth.ts` when you copy this into an app) owns
 * lifetimes and state transitions; this file owns the rules.
 *
 * The four rules it encodes, each of them a bug in a product someone shipped:
 *
 * 1. A `code` in the URL is a credential until it is read. Read it, strip it, then exchange it.
 * 2. A stored token is not proof of sign-in. `/auth/me` is the only authority.
 * 3. "Could not reach the service" is not "signed out". A network blink must not sign anyone out,
 *    and a revoked token must not keep looking live.
 * 4. Never invent a cause. Every refusal reason the service can send maps to a sentence that says
 *    what the person can actually do about it.
 */

/**
 * @typedef {object} AuthUser
 * @property {string} id
 * @property {string} email
 * @property {string | null} name
 * @property {string | null} picture
 * @property {string} provider
 *
 * @typedef {object} AuthSession
 * @property {string} token
 * @property {number} expiresAt
 * @property {AuthUser} user
 */

export const SESSION_STORAGE_KEY = "auth.session.v1";

/** The `/auth/<provider>/start` URL for a given return address. */
export function signInUrl(authUrl, provider, returnTo) {
  return `${normaliseAuthUrl(authUrl)}/auth/${provider}/start?redirect=${encodeURIComponent(returnTo)}`;
}

/** Trim a trailing slash; a base URL with one produces `//auth/...`. */
export function normaliseAuthUrl(value) {
  return value.trim().replace(/\/+$/, "");
}

/**
 * What the page's query string is carrying back from the service.
 *
 * `{ code }` is the 60-second hand-off code; `{ error }` is the service's reason for refusing;
 * `null` is a page that was not reached by a sign-in. When both appear, the **error** wins: a
 * code beside an error is stale or unusable, and guessing otherwise turns a clear refusal into
 * "this sign-in expired".
 *
 * @param {string} search `location.search`
 * @returns {{ code: string } | { error: string } | null}
 */
export function parseAuthCallback(search) {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const error = params.get("auth_error");
  if (typeof error === "string" && error !== "") return { error };
  const code = params.get("auth_code");
  if (typeof code === "string" && code !== "") return { code };
  return null;
}

/**
 * The same query string without `auth_code` and `auth_error`, keeping every other parameter and
 * its order — a deep link such as `?surface=workspace` must survive a sign-in.
 *
 * @param {string} search
 * @returns {string}
 */
export function stripAuthParams(search) {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  params.delete("auth_code");
  params.delete("auth_error");
  const remaining = params.toString();
  return remaining === "" ? "" : `?${remaining}`;
}

/** Every refusal reason the service can send, exactly as it sends them. */
export const SIGN_IN_REASONS = Object.freeze([
  "cancelled",
  "not_configured",
  "email_unverified",
  "bad_id_token",
  "unknown_or_expired_state",
  "redirect_not_allowed",
  "incomplete_callback",
  "no_identity",
]);

export const CODE_INVALID_MESSAGE =
  "That sign-in has already been used or has expired. Start again from this page.";

export const SERVICE_UNREACHABLE_MESSAGE =
  "The app could not reach the account service. Check your connection, then try again.";

const PROVIDER_UNREACHABLE_MESSAGE =
  "Google's side of the sign-in answered with an error, so the sign-in could not finish. Nothing was changed on your account here; try again in a moment.";

/**
 * A refusal reason in a sentence a person can act on.
 *
 * Three rules, each with a failure users have seen in other products: do not invent a cause; say
 * what to do where there is something to do; never claim the account was changed by a failure.
 *
 * @param {string} reason
 * @returns {string}
 */
export function signInErrorMessage(reason) {
  if (reason.startsWith("provider_")) return PROVIDER_UNREACHABLE_MESSAGE;
  switch (reason) {
    case "cancelled":
      return "You cancelled the sign-in before it finished. Nothing has changed — you can start again.";
    case "not_configured":
      return "Sign-in is not set up on this deployment yet, so no account can be used here. Whoever runs this site has to finish configuring it.";
    case "email_unverified":
      return "Google has not verified the email address on that account, and this app only signs in verified addresses. Verify the address with Google, then try again.";
    case "bad_id_token":
      return "Google's confirmation did not check out, so the sign-in was refused. Try again; if it keeps happening, the deployment's Google credentials need attention.";
    case "unknown_or_expired_state":
      return "This sign-in took too long or was started somewhere else, so it expired. Start again from this page.";
    case "redirect_not_allowed":
      return "This address is not one the account service signs people in to. Open the app at its usual address and try again.";
    case "incomplete_callback":
      return "Google did not send back everything the sign-in needed, so it could not finish. Try again.";
    case "no_identity":
      return "Google signed you in but did not share an email address, which this app needs to make an account. Try again and let it share your email.";
    default:
      return `The sign-in did not finish, and this build does not recognise the reason the account service gave (${reason.slice(0, 60)}). Try again.`;
  }
}

/**
 * Read the stored session without assuming storage works.
 *
 * `localStorage` throws on access in some privacy modes; a failed read is "this browser will not
 * tell me", not "no session". Returns null only when there is genuinely nothing usable.
 *
 * @param {{ getItem(key: string): string | null } | null} storage
 * @returns {AuthSession | null}
 */
export function loadSession(storage) {
  if (storage === null) return null;
  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    return isAuthSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** @param {{ setItem(key: string, value: string): void } | null} storage */
export function saveSession(storage, session) {
  if (storage === null) return;
  try {
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* quota or a refusing store: the in-memory copy the caller holds is still valid */
  }
}

/** @param {{ removeItem(key: string): void } | null} storage */
export function clearSession(storage) {
  if (storage === null) return;
  try {
    storage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    /* nothing to do: the caller also forgets it in memory */
  }
}

/** @param {AuthSession} session @param {number} [now] */
export function sessionIsFresh(session, now = Date.now()) {
  return Number.isFinite(session.expiresAt) && session.expiresAt > now;
}

/**
 * @param {unknown} value
 * @returns {value is AuthUser}
 */
export function isAuthUser(value) {
  if (typeof value !== "object" || value === null) return false;
  const record = /** @type {Record<string, unknown>} */ (value);
  return (
    typeof record.id === "string" &&
    typeof record.email === "string" &&
    (record.name === null || typeof record.name === "string") &&
    (record.picture === null || typeof record.picture === "string") &&
    typeof record.provider === "string"
  );
}

/**
 * @param {unknown} value
 * @returns {value is AuthSession}
 */
export function isAuthSession(value) {
  if (typeof value !== "object" || value === null) return false;
  const record = /** @type {Record<string, unknown>} */ (value);
  return typeof record.token === "string" && typeof record.expiresAt === "number" && isAuthUser(record.user);
}

/**
 * @typedef {(url: string, init: RequestInit) => Promise<Response>} FetchLike
 * @typedef {{ authUrl: string, fetch: FetchLike, timeoutMs?: number }} AuthDeps
 */

const DEFAULT_TIMEOUT_MS = 8_000;

/** @param {AuthDeps} deps @returns {RequestInit} */
function initFor(deps, init) {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
  return signal === undefined ? init : { ...init, signal };
}

/**
 * @param {Response} response
 * @returns {Promise<Record<string, unknown> | null>}
 */
async function readJsonBody(response) {
  try {
    const body = await response.json();
    return typeof body === "object" && body !== null ? body : null;
  } catch {
    return null;
  }
}

/**
 * @param {Record<string, unknown> | null} body
 * @returns {string | null}
 */
function errorCodeOf(body) {
  const code = body === null ? undefined : body.error;
  return typeof code === "string" ? code : null;
}

/**
 * Swap a one-time code for a session token. The POST is what makes the code unusable by an
 * `<img src>` or a link preview: only a response body the page reads can produce a token.
 *
 * @param {AuthDeps} deps
 * @param {string} code
 * @returns {Promise<{ kind: "session", session: AuthSession } | { kind: "invalid", message: string } | { kind: "failed", message: string }>}
 */
export async function exchangeCode(deps, code) {
  let response;
  try {
    response = await deps.fetch(
      `${normaliseAuthUrl(deps.authUrl)}/auth/session`,
      initFor(deps, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ code }),
      }),
    );
  } catch {
    return { kind: "failed", message: SERVICE_UNREACHABLE_MESSAGE };
  }
  const body = await readJsonBody(response);
  if (!response.ok) {
    // `code_invalid` is the one refusal worth its own sentence: the 60 seconds ran out or the
    // code was already redeemed, and starting again is the fix. Anything else is the service
    // failing, which the user cannot fix and must not be told they caused.
    if (errorCodeOf(body) === "code_invalid") return { kind: "invalid", message: CODE_INVALID_MESSAGE };
    return { kind: "failed", message: SERVICE_UNREACHABLE_MESSAGE };
  }
  if (body === null) return { kind: "failed", message: SERVICE_UNREACHABLE_MESSAGE };
  const session = { token: body.token, expiresAt: body.expiresAt, user: body.user };
  if (!isAuthSession(session)) return { kind: "failed", message: SERVICE_UNREACHABLE_MESSAGE };
  return { kind: "session", session };
}

/**
 * `GET /auth/me` — the only authority on whether a stored token is still live.
 *
 * Three outcomes, and the distinction is the point: `revoked` (401) is a fact the UI acts on by
 * forgetting the session; `failed` is not knowing, which must not be reported as either
 * signed-in or signed-out. Reporting `failed` as signed-in keeps a revoked session looking live;
 * reporting it as `revoked` signs people out whenever the network blinks.
 *
 * @param {AuthDeps} deps
 * @param {AuthSession} session
 * @returns {Promise<{ kind: "valid", session: AuthSession } | { kind: "revoked" } | { kind: "failed", message: string }>}
 */
export async function verifySession(deps, session) {
  let response;
  try {
    response = await deps.fetch(
      `${normaliseAuthUrl(deps.authUrl)}/auth/me`,
      initFor(deps, {
        method: "GET",
        headers: { authorization: `Bearer ${session.token}`, accept: "application/json" },
      }),
    );
  } catch {
    return { kind: "failed", message: SERVICE_UNREACHABLE_MESSAGE };
  }
  if (response.status === 401) return { kind: "revoked" };
  if (!response.ok) return { kind: "failed", message: SERVICE_UNREACHABLE_MESSAGE };
  const body = await readJsonBody(response);
  const user = body === null ? null : body.user;
  if (!isAuthUser(user)) return { kind: "failed", message: SERVICE_UNREACHABLE_MESSAGE };
  // The service's copy of name, picture and email is the freshest; the token and expiry stay as
  // issued.
  return { kind: "valid", session: { token: session.token, expiresAt: session.expiresAt, user } };
}

/**
 * `POST /auth/logout` — revoke the token server-side.
 *
 * Always resolves: the caller has already forgotten the session locally, and a sign-out that
 * failed because the network was down must not look like a sign-out that did not happen.
 *
 * @param {AuthDeps} deps
 * @param {string} token
 * @returns {Promise<void>}
 */
export async function endSession(deps, token) {
  try {
    await deps.fetch(
      `${normaliseAuthUrl(deps.authUrl)}/auth/logout`,
      initFor(deps, { method: "POST", headers: { authorization: `Bearer ${token}` } }),
    );
  } catch {
    /* the local session is already gone */
  }
}
