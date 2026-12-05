# OAuth 2.0 authorization code + PKCE, hand-rolled

When you call `signIn.social()` in a library, the library does this for you. This reference is
for the cases it cannot help with: a provider the library does not ship (a vendor's private
endpoint, a partner API, an internal IdP), a client that is not a server-rendered framework, or
a flow you must own because the tokens carry a capability you gate on.

Rules that hold regardless of provider:

- **Authorization Code with PKCE. Always.** `response_type=code`, `code_challenge_method=S256`.
  Never the implicit flow, never the password grant.
- **Confidential clients do the exchange server-side.** A client secret in a browser or a mobile
  binary is not a secret. A public client (CLI, SPA, native) has no secret and relies on PKCE alone.
- **One flow per transaction.** A verifier, a `state` and (for OIDC) a `nonce` are generated per
  authorization request, never reused, never constant.
- **The provider is the only source of truth for identity and entitlement.** Anything you gate
  on must be re-checked server-side against a token you verify, not inferred from a claim you
  were handed.

Standards behind this document: RFC 7636 (PKCE), RFC 9700 (OAuth 2.0 Security Best Current
Practice), RFC 6749 (the core protocol), RFC 9207 (`iss` parameter), RFC 8252 (native apps).
Section numbers below refer to those.

## 1. The PKCE pair

`code_verifier` is 43–128 characters from the unreserved set `[A-Za-z0-9-._~]`; RFC 7636 §4.1
recommends 32 octets of CSPRNG output. `code_challenge` is
`BASE64URL(SHA256(ASCII(code_verifier)))` with `=` padding stripped, and the method is `S256`
(§4.2). `S256` is mandatory to implement on the server and the only method that does not expose
the verifier in the authorization request — RFC 9700 §2.1.1 says clients SHOULD avoid methods
that do.

```ts
import { createHash, randomBytes } from "node:crypto";

export interface PkcePair {
  verifier: string;
  challenge: string;
  method: "S256";
}

export function createPkcePair(): PkcePair {
  // 32 octets of CSPRNG output -> 43 base64url characters, inside RFC 7636's 43..128.
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier, "ascii").digest("base64url");
  return { verifier, challenge, method: "S256" };
}
```

`base64url` in Node strips padding for you. If you base64url-encode by hand, strip `=` — a
padded challenge is rejected by some servers and the error does not say why.

Verified: `randomBytes(32).toString("base64url")` produces 43 characters matching
`/^[A-Za-z0-9\-._~]{43,128}$/`, and the challenge matches the standard test vector only when the
digest input is ASCII, not UTF-8. Both hold on Node 25.9.0 and the equivalent Python
(`secrets.token_bytes(32)` → `base64.urlsafe_b64encode(...).rstrip(b"=")`).

**Do not:** derive the verifier from the state, the code, a session id, `Math.random()`, a UUID
(128 bits, and version/variant bits are fixed — the challenge then leaks structure), or anything
you also send to the provider.

## 2. The three requests

### Authorize (browser redirect)

```
GET {authorization_endpoint}
  ?response_type=code
  &client_id={client_id}
  &redirect_uri={redirect_uri}          exact match against the registered value
  &scope={scopes}                       space-delimited
  &state={state}                        CSRF, single use
  &code_challenge={challenge}
  &code_challenge_method=S256
  [&nonce={nonce}]                      OIDC only
```

Build it with `new URL()` and `searchParams.set`, never string concatenation — an unencoded
`&` in a scope or a redirect URI turns one parameter into two.

### Callback (verify, then exchange)

On `GET {redirect_uri}?code=…&state=…`:

1. Compare `state` against the stored value in constant time; if it is absent or wrong, stop —
   do not exchange the code. RFC 9700 §2.1 lets PKCE substitute for `state` as CSRF protection
   when the server supports it, but `state` also carries your per-transaction record, so keep it.
2. If the response carries `error`, handle `access_denied` as a user cancel and everything else
   as a failure (§4.1.2.1 of RFC 6749).
3. If you use OIDC with more than one possible issuer, compare the `iss` parameter against the
   issuer you started with (RFC 9207) before using the code — this is the mix-up defence.
4. Delete the stored verifier/state **before** the exchange, so a replayed callback finds nothing.

### Token exchange (server-side, never from the browser)

```
POST {token_endpoint}
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
&code={code}
&redirect_uri={redirect_uri}            must equal the authorize request's value
&client_id={client_id}
&code_verifier={verifier}
[&client_secret={secret}]               confidential clients only
[&client_assertion=…]                   if you use private_key_jwt instead of a secret
```

The body is form-encoded, not JSON. A JSON body gets `invalid_request` on most servers and
`unsupported_media_type` on the stricter ones.

## 3. Verifier and state storage

The verifier must outlive the user's trip to the provider and must not be readable by the page
that started the flow (XSS) or by another tab's flow.

| Client | Where | Lifetime | Notes |
| - | - | - | - |
| Server-rendered web app | `HttpOnly; Secure; SameSite=Lax` cookie, or a signed server-side session keyed by `state` | 10 minutes, deleted on callback or on error | `Lax` (not `Strict`) so the cookie survives the provider's top-level redirect back |
| SPA with a backend | server-side session on the backend | 10 minutes | the browser never holds the verifier |
| CLI / native | memory, plus the system keychain if the flow can span a restart | 10 minutes | RFC 8252 §7.1: a loopback redirect with an ephemeral port, or a claimed `https`/custom scheme |
| Anything | **never** `localStorage` | — | persists indefinitely, readable by any script on the origin |

Store the whole transaction as one record so it cannot drift: `{ state, verifier, nonce,
redirect_uri, created_at, return_to }`. Reject records older than 10 minutes — that is far beyond
a human consent screen and far shorter than an attacker's patience.

A cookie-based example (framework-agnostic `Response` API shape):

```ts
const TEN_MINUTES = 600;

export function startFlow(url: URL): Response {
  const { verifier, challenge, method } = createPkcePair();
  const state = randomBytes(32).toString("base64url");

  const authorize = new URL(process.env.OAUTH_AUTHORIZE_URL!);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", process.env.OAUTH_CLIENT_ID!);
  authorize.searchParams.set("redirect_uri", process.env.OAUTH_REDIRECT_URI!);
  authorize.searchParams.set("scope", process.env.OAUTH_SCOPES ?? "openid email profile");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", method);

  return new Response(null, {
    status: 302,
    headers: {
      location: authorize.toString(),
      // The verifier never reaches the page; SameSite=Lax survives the redirect back.
      "set-cookie": `oauth_tx=${encodeURIComponent(JSON.stringify({ state, verifier }))}; ` +
        `Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${TEN_MINUTES}`,
      "cache-control": "no-store",
    },
  });
}
```

If the transaction is more than ~2 KB after serialising (it is not, but a `return_to` can grow),
put the record in your store and keep only an opaque id in the cookie.

## 4. Refresh tokens: rotation, reuse detection, concurrency

RFC 9700 §4.14: refresh tokens for public clients MUST be sender-constrained or use rotation.
Rotation means every refresh returns a *new* refresh token and invalidates the previous one. If
the old one is presented again, either an attacker or the legitimate client is using a dead
token — the server then revokes the whole grant and the user must sign in again.

Server rule, and it is the whole security property:

```ts
async function rotate(oldToken: string) {
  const grant = await grants.findByRefreshToken(oldToken);
  if (!grant) {
    // A token that exists in history but is not current => replay. Revoke the family.
    const family = await grants.familyFor(oldToken);
    if (family) await grants.revokeFamily(family.id);
    return { error: "invalid_grant" };
  }
  const next = randomBytes(32).toString("base64url");
  await grants.rotate(grant.id, next);           // one transaction
  return { refresh_token: next, access_token: await mintAccess(grant) };
}
```

Verified against a local reference implementation of this rule: the happy path issues tokens, a
replayed authorization code returns `invalid_grant`, a wrong verifier returns `invalid_grant`,
rotation changes the refresh token, and reusing the pre-rotation token returns `invalid_grant`
while revoking the family.

Two operational consequences that cause real incidents:

- **Concurrency.** Two tabs refresh at the same moment; the second presents a token the first
  already rotated, and reuse detection signs the user out. Either serialise refreshes per session
  (a server-side lock) or allow a short grace window in which the immediately-previous token is
  accepted once. The grace window weakens detection; a lock does not.
- **Crash between mint and store.** If you rotate the server-side token but fail before returning
  it, the client holds a dead token. Make the rotation and the response one durable step, or keep
  the previous token valid until the client proves it received the new one.

Never send a refresh token to the browser if the browser does not need it. In a server-rendered
app the refresh token belongs in an `HttpOnly` cookie or a server-side session, not in JSON the
page can read.

## 5. Access token handling

- Verify before trusting: signature against the provider's JWKS (`kid` lookup, cache the keys,
  refetch on unknown `kid`), `iss` exact match, `aud` contains your client id, `exp`/`nbf` with a
  small clock skew, and `azp`/`client_id` if present. A token that merely *parses* proves nothing.
- Treat the provider's claims as assertions about the provider's domain. A `plan` or `tier` claim
  is not an entitlement you can bill against — re-check it server-side, and if the provider does
  not offer a check, cache the claim with an explicit expiry and mark it informational in the UI.
- Do not log tokens, codes, verifiers, or the raw callback query string. Log the `state` (it is
  single-use) and an outcome, nothing else.

## 6. Error reference

Providers return errors in two places: the callback query string (RFC 6749 §4.1.2.1) and the
token endpoint's JSON body (§5.2). They are not interchangeable; a symptom in one means nothing
about the other.

| Symptom | Where | Cause | Fix |
| - | - | - | - |
| `invalid_request` on authorize | 400 from the provider | Missing `code_challenge`, `code_challenge_method`, `client_id` or `redirect_uri`; or a malformed scope | Build the URL with `URLSearchParams`; send all five |
| `unsupported_response_type` | 400 | Sent `token`/`id_token` instead of `code` | Use the authorization code flow |
| `invalid_scope` | 400 | A scope the client is not allowed; a typo; a scope that needs a product enabled in the console | Copy the scope string from the console; request the minimum |
| `unauthorized_client` | 400 | The client type cannot use this grant (implicit disabled, or a public client trying a secret) | Match the client type to the flow |
| `redirect_uri_mismatch` | Provider's own error page | Registered URI ≠ sent URI: trailing slash, `http` vs `https`, port, `www`, or a preview origin not registered | Register the exact string; copy it from the error page |
| `invalid_authorize_request` / "request not valid" | Provider's error page | The client id is not entitled to that redirect URI or that parameter set — common with vendor-internal clients | Confirm the surface is actually offered to you before building further |
| `access_denied` | Callback query | User cancelled, or an org/admin policy blocks the app | Expected for a cancel; otherwise get the app approved |
| `state_mismatch` / "state verification failed" | Your callback | Two tabs mid-flow, cookie dropped, `SameSite=Strict`, an http→https hop after redirect, or a different browser finished the flow | One flow per tab; `SameSite=Lax`; forward `X-Forwarded-Proto` behind a proxy |
| `invalid_grant` on exchange | Token endpoint | Verifier ≠ the one that produced the challenge; code expired (typically 60 s–10 min); code already redeemed; `redirect_uri` differs from the authorize request | Redeem once, immediately; send the same `redirect_uri`; regenerate the pair per attempt |
| `invalid_grant` on refresh | Token endpoint | Rotated already (lost race or replay), grant revoked, or the refresh token expired | Serialise refreshes; on replay, force a fresh sign-in rather than retrying |
| `invalid_client` | Token endpoint, 401 | Wrong secret, a public client sending a secret, or `client_secret_basic` used where the server expects the secret in the body | Use one client-authentication method consistently, the one the provider documents |
| `unsupported_grant_type` | Token endpoint, 400 | `grant_type` missing or a value the server does not implement | `authorization_code`, then `refresh_token` |
| `invalid_request` on token | Token endpoint, 400 | Body sent as JSON; duplicated parameter; `code_verifier` omitted on a PKCE code | `application/x-www-form-urlencoded`, one value per name |
| Challenge mismatch only in production | Token endpoint | The verifier was stored somewhere lost by a restart or a different instance (in-memory map behind a load balancer) | Store it in the cookie or the shared session store |
| Callback 404 | Browser | The route does not exist, or exists only for some methods | Confirm the callback path handles `GET`; a reverse proxy that strips query strings also shows as a 404 |
| Token works for one hour then everything 401s | Your API | No refresh implemented, or refresh attempts fail silently | Implement rotation with a bounded retry, and surface a re-auth path |
| Duplicate accounts for one human | Your database | Same person via two providers, or a changed email at the provider | Link by `(provider, provider_account_id)`; only auto-link on a verified email |

## 7. Checklist

- [ ] `S256` only. No `plain`, no implicit, no password grant.
- [ ] Verifier: 32 CSPRNG octets, 43–128 unreserved chars, per request, never logged.
- [ ] `state` per request, single-use, compared in constant time, deleted before the exchange.
- [ ] The verifier lives in `HttpOnly; Secure; SameSite=Lax` or a server-side session — never
      `localStorage`.
- [ ] Transaction records expire (10 minutes) and expired ones fail closed.
- [ ] Exchange is server-side, form-encoded, with the same `redirect_uri` as the authorize step.
- [ ] Confidential clients never put the secret in a browser, a mobile binary, or a public repo.
- [ ] Refresh rotation implemented, with reuse detection that revokes the grant family.
- [ ] Concurrent refreshes are serialised (or a documented single-use grace window exists).
- [ ] Access tokens verified (signature, `iss`, `aud`, `exp`) before any decision.
- [ ] Provider claims such as plan/tier are informational unless re-checked server-side.
- [ ] Tokens, codes and verifiers never appear in logs, error responses or analytics.
- [ ] Every registered redirect URI is exact and environment-specific; no wildcards, no
      localhost in production.
- [ ] A smoke test completes the full flow in staging after each deploy.

## 8. When the provider is not a general-purpose IdP

If the only client id you have belongs to another product's CLI, or the authorize endpoint
accepts exactly one redirect URI, you are not integrating an identity provider — you are using
someone's internal client. That is a real constraint, not a bug in your code, and it has
consequences worth stating in the design document before the implementation:

- The redirect URI is fixed, so your callback must live at that exact origin and path.
- Browser-side CORS support on the token endpoint does not make the flow browser-appropriate if
  the refresh token cannot be protected; a public client with a long-lived token is a liability.
- A production deployment may need a same-origin proxy hop in front of an API that reflects CORS
  for localhost only. A proxy is a design decision with its own authz story.
- Anything the vendor can change without notice — an endpoint, a client id, a claim — can break
  you. Isolate it behind one adapter module so the blast radius is one file.
- Say plainly in the UI and the docs what the integration is. Users should not be told the vendor
  endorses your app when you are using a client id registered to someone else's.

## Sources

- RFC 7636 — Proof Key for Code Exchange by OAuth Public Clients (§4.1 verifier, §4.2 challenge,
  §4.6 verification).
- RFC 9700 — Best Current Practice for OAuth 2.0 Security (§2.1 PKCE mandate, §2.1.1 challenge
  methods, §4.14 sender-constrained/rotating refresh tokens, §4.7 CSRF and `state`).
- RFC 6749 — The OAuth 2.0 Authorization Framework (§4.1.2.1 callback errors, §5.2 token errors).
- RFC 9207 — `iss` parameter, for clients that can talk to more than one authorization server.
- RFC 8252 — OAuth 2.0 for Native Apps (loopback redirect, §7.1).
