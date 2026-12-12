/**
 * The sign-in service: Google OAuth, sessions, and the endpoints a browser client needs.
 *
 * Node's built-in `http` only — no dependencies — so this file can be read end to end in one
 * sitting and copied into any runtime. The four design decisions that matter:
 *
 * 1. **The token arrives by a one-time code, not in the callback URL.** The OAuth callback is a
 *    top-level navigation, so everything it carries lands in the address bar, history and every
 *    `Referer`. The callback stores the token server-side and redirects with a 60-second,
 *    single-use code; the app swaps the code for the token over a POST whose response the
 *    browser never navigates to.
 * 2. **Bearer headers, no cookies.** The app and this service are different origins, so a cookie
 *    would be a third-party cookie and would need `SameSite=None`. A header the page attaches
 *    deliberately is stronger, and CSRF stops being a category of bug.
 * 3. **CORS is an origin allowlist, never `*`.** With a wildcard, any page could POST a stolen
 *    code to `/auth/session` and read the token out of the response. The same list gates the
 *    login redirect target, so the two cannot drift.
 * 4. **Only verified email counts.** `email_verified` must be the boolean `true`.
 */

import { createServer } from "node:http";

import { ConfigError, isAllowedRedirect, readConfig } from "./config.mjs";
import {
  PROVIDERS,
  authorizeUrl,
  decodeJwtPayload,
  exchangeCode,
  fetchProfile,
  idTokenProblem,
  mintCode,
  mintState,
} from "./oauth.mjs";
import { consumeLoginCode, consumeLoginState, createStore, sweep, upsertUser } from "./store.mjs";
import {
  createSession,
  mintUserId,
  resolveSession,
  revokeSession,
} from "./sessions.mjs";

const MAX_BODY_BYTES = 64 * 1024;

/**
 * @param {{ config: ReturnType<typeof readConfig>, store: ReturnType<typeof createStore>, fetchImpl?: typeof fetch, now?: () => number }} options
 */
export function createApp({ config, store, fetchImpl = fetch, now = () => Date.now() }) {
  /**
   * @param {import("node:http").ServerResponse} res
   * @param {number} status
   * @param {object} body
   * @param {Record<string, string>} [headers]
   */
  const sendJson = (res, status, body, headers = {}) => {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(payload),
      "cache-control": "no-store",
      ...headers,
    });
    res.end(payload);
  };

  /** @param {import("node:http").ServerResponse} res @param {number} status @param {string} location */
  const redirect = (res, status, location) => {
    res.writeHead(status, { location, "cache-control": "no-store", "content-length": "0" });
    res.end();
  };

  /**
   * @param {import("node:http").IncomingMessage} req
   * @returns {Promise<Record<string, unknown> | null>}
   */
  const readJsonBody = async (req) => {
    let size = 0;
    /** @type {Buffer[]} */
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) return null;
      chunks.push(chunk);
    }
    if (size === 0) return null;
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      return typeof parsed === "object" && parsed !== null ? parsed : null;
    } catch {
      return null;
    }
  };

  /**
   * Bearer token, or null. No cookies, by design.
   *
   * @param {import("node:http").IncomingMessage} req
   */
  const authenticate = (req) => {
    const header = req.headers.authorization;
    if (typeof header !== "string" || !header.toLowerCase().startsWith("bearer ")) return null;
    const token = header.slice(7).trim();
    return token === "" ? null : resolveSession(store, token, now());
  };

  /**
   * Apply CORS from the allowlist. `Vary: Origin` is unconditional, or a cache serves one
   * origin's response to another.
   *
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   * @returns {boolean} whether this was a preflight that has been answered
   */
  const applyCors = (req, res) => {
    const origin = req.headers.origin;
    if (typeof origin === "string" && config.allowedOrigins.includes(origin.toLowerCase())) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "Origin");
      res.setHeader("access-control-allow-credentials", "true");
      res.setHeader("access-control-allow-headers", "authorization, content-type");
      res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
      res.setHeader("access-control-max-age", "600");
    }
    if (req.method === "OPTIONS") {
      // A preflight from an origin that is not listed gets no CORS headers at all: that is the
      // browser's refusal, and a 403 the page cannot read would add nothing to it.
      res.writeHead(204, { "content-length": "0" });
      res.end();
      return true;
    }
    return false;
  };

  /**
   * The provider round trip. Exposed so tests can inject `fetchImpl` and a clock.
   *
   * @param {(reason: string, status: number) => void} fail
   * @param {{ code: string, state: string }} params
   */
  const completeCallback = async (fail, { code, state }) => {
    if (config.google === null) return fail("not_configured", 503);
    const loginState = consumeLoginState(store, state, now());
    if (loginState === null) return fail("unknown_or_expired_state", 400);
    // Re-checked even though it was checked before it was stored: a row written by an older
    // deployment must not become a way to skip today's allowlist.
    if (!isAllowedRedirect(loginState.appRedirect, config.allowedOrigins)) {
      return fail("redirect_not_allowed", 400);
    }

    /** @type {{ subject: string, email: string, emailVerified: boolean, name: string | null, picture: string | null }} */
    let identity;
    try {
      const descriptor = PROVIDERS.google;
      const redirectUri = `${config.publicUrl}/auth/google/callback`;
      const tokens = await exchangeCode(
        descriptor,
        {
          clientId: config.google.clientId,
          clientSecret: config.google.clientSecret,
          redirectUri,
          code,
        },
        fetchImpl,
      );
      const problem = idTokenProblem(decodeJwtPayload(tokens.idToken ?? ""), {
        clientId: config.google.clientId,
        issuer: descriptor.issuer,
      });
      if (problem !== null) return fail("bad_id_token", 400);
      const profile = await fetchProfile(descriptor, tokens.accessToken, fetchImpl);
      identity = descriptor.identity(profile);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[auth] provider exchange failed: ${message}`);
      return fail(`provider_error`, 502);
    }

    if (identity.subject === "" || identity.email === "") return fail("no_identity", 400);
    if (!identity.emailVerified) return fail("email_unverified", 403);

    const user = upsertUser(
      store,
      {
        id: mintUserId(),
        provider: "google",
        subject: identity.subject,
        email: identity.email,
        name: identity.name,
        picture: identity.picture,
      },
      now(),
    );

    const handoff = mintCode();
    store.loginCodes.set(handoff, {
      userId: user.id,
      createdAt: now(),
      expiresAt: now() + config.codeTtlMs,
      consumedAt: null,
    });
    return { destination: loginState.appRedirect, code: handoff };
  };

  /**
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  const handler = async (req, res) => {
    if (applyCors(req, res)) return;
    const url = new URL(req.url ?? "/", config.publicUrl);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = req.method ?? "GET";

    try {
      if (method === "GET" && (path === "/" || path === "/health")) {
        const ok = config.google !== null;
        // `/` answers the same body as `/health` because platform probes hit `/`: a 404 there
        // reads like a failed deploy when the service is fine.
        return sendJson(res, 200, {
          ok: true,
          google: config.google === null ? "not configured" : "configured",
          allowedOrigins: config.allowedOrigins,
          // Not a secret: it is the reason the button is disabled.
          providers: [{ id: "google", label: "Google", available: ok }],
        });
      }

      if (method === "GET" && path === "/auth/providers") {
        const available = config.google !== null;
        return sendJson(res, 200, {
          providers: [
            { id: "google", label: "Google", available },
            // Listed as unavailable rather than omitted, so the UI can show the plan instead of
            // a feature appearing from nowhere one day.
            { id: "github", label: "GitHub", available: false },
          ],
          configured: available,
        });
      }

      if (method === "GET" && path === "/auth/google/start") {
        if (config.google === null) {
          return sendJson(res, 503, {
            error: "google_not_configured",
            message:
              "Google sign-in is not configured on this deployment yet. An operator sets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
          });
        }
        const target =
          url.searchParams.get("redirect") ?? config.allowedOrigins[0] ?? null;
        if (target === null || !isAllowedRedirect(target, config.allowedOrigins)) {
          return sendJson(res, 400, {
            error: "redirect_not_allowed",
            message: "That address is not one this service signs people in to.",
          });
        }
        const state = mintState();
        store.loginStates.set(state, {
          appRedirect: target,
          provider: "google",
          createdAt: now(),
          expiresAt: now() + config.stateTtlMs,
          consumedAt: null,
        });
        return redirect(
          res,
          302,
          authorizeUrl(
            PROVIDERS.google,
            { clientId: config.google.clientId, redirectUri: `${config.publicUrl}/auth/google/callback` },
            state,
          ),
        );
      }

      if (method === "GET" && path === "/auth/google/callback") {
        /** @param {string} reason @param {number} _status */
        const fail = (reason) => {
          // The reason is shown to the person at the browser because some are theirs to act on
          // ("cancelled"); the operator-facing detail is logged, never placed in the URL.
          console.error(`[auth] google callback refused: ${reason}`);
          const target = new URL(config.allowedOrigins[0] ?? config.publicUrl);
          target.searchParams.set("auth_error", reason);
          return redirect(res, 302, target.toString());
        };
        if (typeof url.searchParams.get("error") === "string") return fail("cancelled");
        const code = url.searchParams.get("code") ?? "";
        const state = url.searchParams.get("state") ?? "";
        if (code === "" || state === "") return fail("incomplete_callback");
        const result = await completeCallback(fail, { code, state });
        if (result === undefined) return;
        const destination = new URL(result.destination);
        destination.searchParams.set("auth_code", result.code);
        return redirect(res, 302, destination.toString());
      }

      if (method === "POST" && path === "/auth/session") {
        const body = await readJsonBody(req);
        const code = body !== null && typeof body.code === "string" ? body.code : "";
        if (code === "") return sendJson(res, 400, { error: "code_required" });
        const row = consumeLoginCode(store, code, now());
        if (row === null) {
          return sendJson(res, 400, {
            error: "code_invalid",
            message: "This sign-in link has expired or was already used.",
          });
        }
        const session = createSession(store, {
          userId: row.userId,
          ttlMs: config.sessionTtlMs,
          userAgent: req.headers["user-agent"] ?? null,
          now: now(),
        });
        const user = store.users.get(row.userId);
        return sendJson(res, 200, {
          token: session.token,
          expiresAt: session.expiresAt,
          user: user
            ? {
                id: user.id,
                email: user.email,
                name: user.name,
                picture: user.picture,
                provider: user.provider,
              }
            : null,
        });
      }

      if (method === "GET" && path === "/auth/me") {
        const user = authenticate(req);
        if (user === null) return sendJson(res, 401, { error: "not_signed_in" });
        return sendJson(res, 200, {
          user: {
            id: user.id,
            email: user.email,
            emailVerified: user.emailVerified,
            name: user.name,
            picture: user.picture,
            provider: user.provider,
          },
        });
      }

      if (method === "POST" && path === "/auth/logout") {
        const header = req.headers.authorization;
        const token =
          typeof header === "string" && header.toLowerCase().startsWith("bearer ")
            ? header.slice(7).trim()
            : "";
        if (token !== "") revokeSession(store, token, now());
        // 204 even for an unknown token: telling a caller a token was not valid is a way to test
        // tokens.
        res.writeHead(204, { "cache-control": "no-store", "content-length": "0" });
        res.end();
        return;
      }

      return sendJson(res, 404, { error: "not_found" });
    } catch (error) {
      console.error(`[auth] unhandled: ${error instanceof Error ? error.stack : error}`);
      if (!res.headersSent) sendJson(res, 500, { error: "internal" });
    }
  };

  return createServer(handler);
}

/**
 * Start the service. Kept separate from `createApp` so a test can start it on port 0.
 *
 * @param {{ env?: Record<string, string | undefined> }} [options]
 */
export function start({ env = process.env } = {}) {
  let config;
  try {
    config = readConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`[auth] refusing to start: ${error.message}`);
      process.exit(1);
    }
    throw error;
  }
  const store = createStore();
  const server = createApp({ config, store });
  server.listen(config.port, "0.0.0.0", () => {
    console.log(
      `[auth] listening on :${config.port} — public ${config.publicUrl}, google ${
        config.google === null ? "NOT configured" : "configured"
      }, origins ${config.allowedOrigins.join(", ")}`,
    );
  });
  const timer = setInterval(() => {
    const counts = sweep(store);
    if (counts.states || counts.codes || counts.sessions) {
      console.log(`[auth] swept ${counts.sessions} sessions, ${counts.states} states, ${counts.codes} codes`);
    }
  }, 60 * 60 * 1000);
  timer.unref();
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 8_000).unref();
    });
  }
  return { server, config, store };
}
