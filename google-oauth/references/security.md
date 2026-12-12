# Security rules, and why each exists

Every rule below is a bug someone shipped. They are ordered roughly by how much damage getting
them wrong does.

## 1. `state` is a single-use row, not a signed cookie

`state` proves the callback belongs to a sign-in **this** browser started. A cookie can be
planted by the attacker's own browser, so it proves nothing. A signed JWT can be minted by the
attacker only if they hold the key — but it still cannot be consumed, and the point is
single-use.

Consume it inside the reading statement:

```sql
update login_states set consumed_at = now()
where state = $1 and consumed_at is null and expires_at > now()
returning app_redirect
```

Two concurrent callbacks cannot both consume the same row. A select-then-update can.

## 2. Only `email_verified === true` signs anyone in

Google returns `email_verified: false` for some account types. An unverified address is not
evidence of anything, and treating it as identity is how "sign in as someone else" bugs happen.

```js
// Wrong: "true", 1, absent and null all pass.
if (profile.email_verified) …

// Right: only the boolean true passes.
if (profile.email_verified === true) …
```

## 3. Identity is the provider's subject, never the email

Emails are reassigned; a subject id is not. Upsert on `(provider, provider_sub)` with a unique
constraint, so one person may hold rows for several providers, and a changed email updates a
row rather than creating a second one.

## 4. The code exchange is server-to-server, and its errors stay there

The client secret never leaves the server. A provider's error body can echo the redirect URI and,
on some providers, part of the secret — so log it and return a short reason.

## 5. The `id_token` is decoded but not trusted

Decoding without verifying is fine **only** because it is used for an `iss`/`aud` cross-check and
never as identity:

- `iss === "https://accounts.google.com"`
- `clientId ∈ aud`

The profile comes from the userinfo endpoint over TLS with the access token. If you do want to
verify the signature, fetch Google's JWKS and check the signature properly — but do not mix the
two and call the unsigned decode "verification".

## 6. No token in a URL

The callback is a top-level navigation: its query string is in the address bar, the tab's
history, and the `Referer` of every request the destination page makes. Hand the browser a
60-second single-use code and swap it over a POST.

| Bad | Why |
| - | - |
| `?token=<session token>` in the callback | Three leak paths, and a session with a 30-day lifetime |
| `response_type=token` | The token is in the fragment and readable by any script |
| `GET /auth/session?code=` | An `<img src>` or link preview redeems it; the body is never read |
| The code left in the URL after exchange | A reload or a shared URL replays it (it fails, but it is still a credential in history) |

## 7. Store the hash, hand out the token once

`sessions.id = sha256(token)` in hex. The token exists nowhere server-side, so a database dump is
a list of expired rows rather than a set of live credentials. The consequence — a token cannot be
recovered, only replaced — is the same one password hashing accepts.

## 8. CORS is an allowlist that also gates redirects

One list, two users, so the two cannot drift: only an allowed origin may begin a sign-in, and
only an allowed origin may read the token response. `Access-Control-Allow-Origin: *` on
`/auth/session` would let any page POST a stolen code and read the token.

Set `Vary: Origin` unconditionally, or a CDN caches one origin's response and serves it to
another. A preflight from an unlisted origin gets **no** CORS headers — that is the browser's
refusal, and a 403 the page cannot read adds nothing.

## 9. Bearer headers, not cookies, for a cross-origin service

A cookie from a different origin is a third-party cookie, blocked by default in current browsers.
The workaround, `SameSite=None`, is weaker than a header the page must attach deliberately — and
a cross-site form cannot attach a header, so CSRF stops being a category of bug.

## 10. Bearer and password checks are constant-time

Compare tokens and secrets with `timingSafeEqual`, after a length check. A length difference is
not a useful leak; a byte-by-byte early exit is.

## 11. Sign-out is idempotent

`204` even for an unknown token. Telling a caller a token was not valid is a way to test tokens.

## 12. Sweep expired state

Expired states, codes and sessions are removed on a schedule. An unswept table is a growing list
of almost-credentials.

## PKCE, and when this flow does not apply

This flow is a **confidential client**: a server that can hold a secret and exchange the code
itself. A public client — a CLI, a native app, or an SPA with no backend — has no secret, and
must use **PKCE** (RFC 7636) instead: `code_challenge_method=S256`, a per-attempt verifier, and
the verifier supplied at exchange. The implicit flow and the resource-owner password grant are
never correct.

Standards: RFC 6749 (core), RFC 9700 (security BCP), RFC 7636 (PKCE), RFC 9207 (`iss`).
