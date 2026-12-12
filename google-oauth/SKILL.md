---
name: google-oauth
description: "Add, review or repair Google sign-in for a web application: the OAuth 2.0 authorization-code flow, Google Cloud OAuth client setup, state and replay protection, server-side code exchange, verified-email identity rules, a one-time hand-off code so no token lands in a URL, opaque bearer sessions, CORS origin allowlists, and the failure sentences users see. Use when asked to add 'Sign in with Google', fix a broken Google login, register a redirect URI, diagnose redirect_uri_mismatch / invalid_client / email_unverified, replace an insecure implicit or token-in-URL flow, build a small auth service, or implement Google OAuth in Node, Bun, TypeScript, Express, Next.js, Cloudflare Workers or a plain HTTP server. Not for ChatGPT/OpenAI sign-in (use chatgpt-oauth), nor for general OAuth provider work that is not Google."
compatibility: "Needs Google Cloud Console access to create an OAuth client and register a redirect URI, and a place to keep a client secret server-side. The server template is dependency-free Node 20+ (node:http, node:crypto); the browser rules are framework-agnostic TypeScript and are tested with Bun. If you cannot create a Google client, the templates still run with a 'not configured' state, and the flow can be verified against a faked provider."
license: MIT
---

# /google-oauth

Implement Google sign-in correctly the first time, and diagnose it when it breaks. The
template is a small, dependency-free service you can drop into any Node host, plus the browser
rules that decide what a person sees.

**The rule that shapes everything: a token must never arrive in a URL, and identity must come
from verified evidence.** The callback is a top-level navigation, so its query string is in the
address bar, history and every `Referer`. The flow below hands the browser a short-lived,
single-use *code* instead and swaps it for the token over a POST nobody navigates to.

## Invocation

```
/google-oauth                          add Google sign-in to this app
/google-oauth review                   audit an existing Google flow
/google-oauth diagnose redirect_uri_mismatch
/google-oauth service                  build only the account service
```

Read the target project's `AGENTS.md`/`CLAUDE.md` first and obey it. Find the existing auth entry
point before writing anything; if there is one, extend it rather than adding a second sign-in.

## What the flow is

```
app ──▶ /auth/google/start?redirect=<app origin>
          │  mint state; store (state, app_redirect) for 10 min
          └─▶ 302 accounts.google.com/o/oauth2/v2/auth?...

      [ user consents ]

google ──▶ /auth/google/callback?code=…&state=…
          │  consume state exactly once (conditional update)
          │  POST code + client_secret → tokens   (server to server)
          │  check id_token iss/aud; GET userinfo with the access token
          │  require email_verified === true
          │  upsert user on (provider, provider_sub)
          │  store a one-time auth_code (60 s)
          └─▶ 302 <app origin>?auth_code=…

app ──▶ POST /auth/session { code }        (a POST, not a navigation)
          │  consume the code exactly once; mint a session token
          └─▶ { token, expiresAt, user }   token stored only as sha256

app ──▶ GET /auth/me  Authorization: Bearer <token>
```

## Tooling and templates

| Path | What it is |
| - | - |
| `templates/server/` | A dependency-free Google OAuth service: `app.mjs` (routes), `oauth.mjs` (provider descriptor, exchange, id_token checks), `sessions.mjs` (hash-only tokens), `config.mjs` (validated origin allowlist), `store.mjs` (in-memory, with the SQL it stands in for). `node --test test/*.test.mjs` runs 20 tests over real HTTP with only Google faked. |
| `templates/client/session.ts` | The browser rules: callback parsing, URL stripping, storage that degrades, the exchange, `/auth/me`, logout, and the sentence for every refusal reason. `bun test` runs 15 tests. |
| `templates/server/.env.example` | Every variable, documented, with the callback URI spelled out. |

Copy what you need; do not vendor the tests' fakes into production code. Run the template's own
tests after copying, and the target project's typecheck and lint before claiming success.

## Workflow

1. **Read the target.** Stack, host, where sessions live, whether a proxy terminates TLS, the
   existing auth code and its tests. [references/integration.md](references/integration.md)
2. **Create the Google client.** Web application type; register exactly
   `<AUTH_PUBLIC_URL>/auth/google/callback` — `https`, no trailing slash, no path. Add the two
   secrets to the server's environment, never to a bundle, a repository or an `env:` block that
   shadows a secret. [references/google-cloud.md](references/google-cloud.md)
3. **Validate configuration once, at boot.** Origin allowlist non-empty, half a Google client
   rejected, `AUTH_PUBLIC_URL` a bare origin. Refuse to start rather than start misconfigured.
   [references/configuration.md](references/configuration.md)
4. **Implement the server flow** from `templates/server/`. Keep the provider descriptor separate
   from the state/session machinery. [references/server-flow.md](references/server-flow.md)
5. **Implement the browser half** from `templates/client/session.ts`, or wire the same rules into
   the existing hook. Read the code, strip it from the URL, exchange it, verify the token.
   [references/client-flow.md](references/client-flow.md)
6. **Apply the security rules** deliberately: single-use state, verified email, hash-only
   sessions, origin-checked CORS, provider errors kept server-side.
   [references/security.md](references/security.md)
7. **Test the failure paths**, not just the happy path: replayed code, replayed state, unverified
   email, wrong-client id_token, disallowed redirect, CORS preflight from an unknown origin.
   [references/testing.md](references/testing.md)
8. **Write the sentences.** Every refusal reason maps to something the person can act on; an
   unreachable service is not a sign-out. [references/failure-modes.md](references/failure-modes.md)

## Non-negotiable rules

1. **Authorization code, server-side exchange.** Never the implicit flow, never a token in a
   fragment, never a client secret in a browser bundle. A public client (CLI, SPA with no
   backend) uses PKCE and no secret instead.
2. **`state` is minted per attempt and consumed exactly once**, inside the statement that reads
   it. Not a signed cookie: the point is to prove the callback belongs to *this* browser's login.
3. **Identity is the provider subject, never the email.** Upsert on `(provider, provider_sub)`;
   emails are reassigned, subjects are not.
4. **Only `email_verified === true` signs anyone in.** `"true"`, `1`, absent and null all fail
   closed with a refusal, not a default.
5. **The token never appears in a URL.** The callback carries a 60-second single-use code; the
   swap is a POST whose response the browser reads.
6. **Store the hash, hand out the token once.** `sha256(token)` in the store; the token exists
   nowhere server-side.
7. **CORS is an allowlist that also gates redirects.** One list, so the two cannot drift. Never
   `Access-Control-Allow-Origin: *` on an endpoint that returns a token.
8. **Provider errors do not reach the browser.** Log the detail; return a short reason. A
   provider error body can echo the redirect URI and part of the secret.

## Prohibited

Putting a session token in the callback URL; `response_type=token`; validating `state` with a
truthiness check instead of consuming it; trusting `email` without `email_verified`; logging
tokens, codes or `Authorization` headers; wildcard CORS; storing the token verbatim in the
database; treating "network failed" as "signed out"; shipping a client secret to the browser;
claiming sign-in works without completing a real round trip.

## Diagnosing a broken sign-in

Start at the last step that worked. [references/failure-modes.md](references/failure-modes.md)
has the full table; the four that account for most reports:

| Symptom | Usually |
| - | - |
| `redirect_uri_mismatch` | The registered URI differs by scheme, host, port, or trailing slash. Google compares strings. |
| `invalid_client` | Client id and secret are swapped, truncated, or stale by one deployment (a secret is inert until redeploy). |
| `email_unverified` | The account's address is not verified, or the check accepted a non-boolean. |
| Nothing happens after consent | The callback redirect target is not on the allowlist, or the app never exchanged the code. |

## Done when

A real round trip completes — consent, callback, exchange, `/auth/me` returns the person — and
these are each demonstrated: a replayed code is refused, a replayed state is refused, an
unverified email is refused, a disallowed redirect is refused, a cross-origin preflight from an
unlisted origin gets no CORS headers, and sign-out makes the old token 401. Then the target
project's own tests, typecheck and lint pass.

## References

| File | Read at |
| - | - |
| [google-cloud.md](references/google-cloud.md) | Creating the client, redirect URIs, secrets |
| [configuration.md](references/configuration.md) | Boot validation, environment, hosting |
| [server-flow.md](references/server-flow.md) | Start, callback, exchange, sessions |
| [client-flow.md](references/client-flow.md) | Callback parsing, storage, verify, sign-out |
| [security.md](references/security.md) | The rules and the SQL behind them |
| [testing.md](references/testing.md) | Failure paths, fakes, what to assert |
| [failure-modes.md](references/failure-modes.md) | Diagnosing a broken flow |
| [integration.md](references/integration.md) | Fitting into an existing app and stack |
| [providers.md](references/providers.md) | Adding a second provider without a rewrite |
