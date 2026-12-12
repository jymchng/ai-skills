# Testing the flow

The template proves the flow with real HTTP and only the two calls to Google faked. That is the
right seam: everything you wrote is exercised, and nothing depends on Google being reachable.

## What the template tests

`templates/server/test/`:

- **rules** — origin normalisation, redirect comparison by origin (including the
  `app.example.com.evil.test` case), config refusals, authorization URL parameters,
  `email_verified` failing closed, `iss`/`aud` checks, state and token entropy.
- **flow** — the whole round trip over a listening server: start → callback → exchange → `/auth/me`
  → logout, plus a replayed code, a replayed state, an unverified email, another client's
  `id_token`, a disallowed redirect, CORS allow/deny/preflight, and the bearer-only rule.

Run them:

```bash
cd templates/server && node --test test/*.test.mjs
cd templates/client && bun test
```

## The fakes

Only two endpoints are faked, and each is a fixed response:

```js
if (url === "https://oauth2.googleapis.com/token") {
  return new Response(JSON.stringify({ access_token: "…", id_token: jwt({...}) }), { status: 200 });
}
if (url === "https://openidconnect.googleapis.com/v1/userinfo") {
  return new Response(JSON.stringify({ sub, email, email_verified: true, name, picture }));
}
```

The `id_token` is built with real base64url segments so the decode path runs. Inject `fetch` into
the app; never monkey-patch the global.

## What to assert, at minimum

| Case | Expected |
| - | - |
| Happy path | 302 to the provider; callback 302 with `auth_code`; exchange 200; `/auth/me` 200 |
| The redirect contains no token | `auth_code` present, `token` absent |
| Replayed `auth_code` | 400 `code_invalid` |
| Replayed `state` | `auth_error=unknown_or_expired_state` |
| `email_verified: false` | `auth_error=email_unverified`, no session row |
| `id_token` for another `aud` | `auth_error=bad_id_token` |
| Redirect target off the allowlist | 400 before any state is stored |
| CORS from an unlisted origin | No `Access-Control-Allow-Origin` |
| Bearer after logout | 401 |
| Cookie instead of bearer | 401 |

## Unit tests worth having on the client

- `parseAuthCallback` reads a code, and an error wins beside a code.
- `stripAuthParams` keeps every other parameter and its order.
- `signInErrorMessage` has a sentence for every reason the service can send, and the fallback
  repeats the unknown token instead of inventing a cause.
- `loadSession` returns `null` from a store that throws, not a crash.
- `verifySession` distinguishes 401 (revoked) from a network error (failed) from valid.
- `endSession` resolves when the service is unreachable.

## When there is no test runner in the target

The server template needs nothing but Node. The client module has no imports, so a one-file
`node --test` harness works after stripping types, or run it with Bun's built-in test runner. If
the project has its own runner, port the assertions; do not skip them because the harness differs.

## Live verification

After the unit tests, complete one real round trip in a browser and confirm:

1. Consent appears, and the account chooser has the account you expect.
2. The app arrives with `?auth_code=` and the URL is stripped immediately.
3. A reload does not replay the code.
4. Sign-out, then a reload, is still signed out (401 → session forgotten).

Record what you did not verify. "The tests pass" is not "sign-in works"; both are needed.
