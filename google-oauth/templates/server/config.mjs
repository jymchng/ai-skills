/**
 * Configuration, resolved and validated once.
 *
 * Three of these decide whether the service is safe, and each has a wrong default that "works":
 * the origin allowlist (a wildcard hands tokens to any site), `Secure` cookies (off, and they
 * travel over plain HTTP), and whether the Google client exists at all (unset, and the button
 * leads to a provider error page instead of an honest message).
 *
 * Reading them in one function means boot can log what was decided, and a test can assert the
 * refusal without a network or a database.
 */

/** A configuration the service refuses to start with. */
export class ConfigError extends Error {
  /** @param {string} message what is wrong, in the operator's terms */
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

/**
 * Normalise an origin, or return null when the value is not a bare origin.
 *
 * Paths, queries and fragments are rejected: accepting them would let a redirect target through
 * a check that looked like an origin allowlist.
 *
 * @param {string} value
 * @returns {string | null}
 */
export function normaliseOrigin(value) {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return null;
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url.origin.toLowerCase();
}

/**
 * Parse `AUTH_ALLOWED_ORIGINS` (comma-separated) into normalised, deduplicated origins.
 *
 * @param {string | undefined} raw
 * @returns {string[]}
 */
export function parseAllowedOrigins(raw) {
  if (raw === undefined || raw.trim() === "") return [];
  const seen = new Set();
  for (const part of raw.split(",")) {
    const origin = normaliseOrigin(part);
    if (origin !== null) seen.add(origin);
  }
  return [...seen];
}

/**
 * Is this redirect target on the allowlist?
 *
 * The check is on the parsed **origin**, not a string prefix: a `startsWith` test accepts
 * `https://app.example.com.evil.test`, which is the whole bug class.
 *
 * @param {string} target
 * @param {readonly string[]} allowed
 * @returns {boolean}
 */
export function isAllowedRedirect(target, allowed) {
  let url;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  return allowed.includes(url.origin.toLowerCase());
}

/**
 * @typedef {object} Config
 * @property {number} port
 * @property {string} publicUrl
 * @property {string[]} allowedOrigins
 * @property {{ clientId: string, clientSecret: string } | null} google
 * @property {number} sessionTtlMs
 * @property {number} stateTtlMs
 * @property {number} codeTtlMs
 */

/**
 * Resolve and validate configuration.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {Config}
 */
export function readConfig(env) {
  const publicUrl = (env.AUTH_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");
  if (publicUrl === "") {
    throw new ConfigError("AUTH_PUBLIC_URL is not set. It is the origin the provider redirects back to.");
  }
  if (normaliseOrigin(publicUrl) === null) {
    throw new ConfigError(`AUTH_PUBLIC_URL must be a bare origin, got ${JSON.stringify(publicUrl)}.`);
  }

  const allowedOrigins = parseAllowedOrigins(env.AUTH_ALLOWED_ORIGINS);
  if (allowedOrigins.length === 0) {
    throw new ConfigError(
      "AUTH_ALLOWED_ORIGINS is empty. Refusing to start: without it every sign-in could return a session token to any site that asks.",
    );
  }

  const clientId = (env.GOOGLE_CLIENT_ID ?? "").trim();
  const clientSecret = (env.GOOGLE_CLIENT_SECRET ?? "").trim();
  // Half a client is a typo, not a configuration. Failing loudly beats hiding the mistake behind
  // a polite "not available yet".
  if ((clientId === "") !== (clientSecret === "")) {
    throw new ConfigError(
      "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together. One of them is missing.",
    );
  }

  return {
    port: Number(env.PORT ?? 8080),
    publicUrl,
    allowedOrigins,
    google: clientId === "" ? null : { clientId, clientSecret },
    // 30 days: long enough that a returning user does not sign in weekly, short enough that a
    // stolen token has a deadline.
    sessionTtlMs: Number(env.AUTH_SESSION_TTL_MS ?? 30 * 24 * 60 * 60 * 1000),
    stateTtlMs: Number(env.AUTH_STATE_TTL_MS ?? 10 * 60 * 1000),
    codeTtlMs: Number(env.AUTH_CODE_TTL_MS ?? 60 * 1000),
  };
}
