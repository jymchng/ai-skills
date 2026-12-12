# Diagnosing a broken Google sign-in

Start at the last step that worked. The four stages are: the button navigates → the provider
consents → the callback returns → the app holds a session. Each has its own evidence.

## The table

| Symptom | Where | Usually | Fix |
| - | - | - | - |
| Button is disabled / `available:false` | Before the flow | No client configured, or the process started before secrets were set | Set both secrets, redeploy (secrets are read at boot) |
| `503 google_not_configured` | `/auth/google/start` | Same as above | Same |
| `400 redirect_not_allowed` | `/auth/google/start` | The `redirect` query is not on `AUTH_ALLOWED_ORIGINS` | Add the origin (lowercase, no trailing slash) and redeploy |
| Google's `redirect_uri_mismatch` | Google | The registered URI differs by scheme, host, port, or trailing slash | Register exactly `<AUTH_PUBLIC_URL>/auth/google/callback` |
| Google's `invalid_client` | Google | Id and secret swapped, truncated, or stale (secret set but not redeployed) | Re-set both, redeploy, check `/health` |
| Consent never appears for one person | Google | App still in "Testing"; the person is not a test user | Add them, or publish the app |
| `auth_error=unknown_or_expired_state` | Callback | The state row was already consumed or expired (10 min), or the callback hit a different deployment/database | Check the deployment and the `AUTH_STATE_TTL_MS`; ensure one database |
| `auth_error=email_unverified` | Callback | The account's address is unverified, or the check accepted a non-boolean | Correct check to `=== true`; the user verifies with Google |
| `auth_error=bad_id_token` | Callback | `aud`/`iss` did not match, or the token expired in flight | Check the client id in config matches the one that minted the token |
| `auth_error=no_identity` | Callback | The profile carried no `sub` or no `email` | Request `openid email profile`; check the userinfo response |
| `auth_error=provider_error` | Callback | The exchange or userinfo call failed | Read the server log; the reason is deliberately not in the URL |
| Loop back to sign-in, no error | App | The app never exchanged `auth_code`, or exchanged it and dropped the token | Check the hook reads, strips, then POSTs; check storage is not throwing |
| `code_invalid` on the first try | App | The code expired (60 s) before the exchange, or it was consumed by a duplicate request | Exchange once, immediately; do not retry the same code |
| Signed in, then signed out on reload | App | `/auth/me` returned 401 (revoked/expired) and the app treated it as a sign-out | Expected; check the session TTL and whether something revoked it |
| "Could not reach the account service" | App | CORS refused, the URL is wrong, or the service is down | Check `AUTH_ALLOWED_ORIGINS`, the auth URL, and the network tab |
| Works locally, fails in production | Anywhere | The local origin is not on the allowlist, or the production redirect URI is not registered | Add both to their respective lists |

## The loop that turns a mystery into a datum

1. **Open the network tab** on the sign-in click. Did the browser navigate to
   `<auth>/auth/google/start`? If not, the app's `signInUrl` or `onSignIn` is wrong.
2. **Look at the start response.** A 302 to `accounts.google.com` is good. JSON is a refusal: read
   its `error` (`google_not_configured`, `redirect_not_allowed`).
3. **After consent**, is the browser on `.../auth/google/callback` or on Google with an error? If
   Google, read the error (`redirect_uri_mismatch`, `invalid_client`).
4. **On the callback**, did it 302 to the app or back with `auth_error`? The reason names the
   stage.
5. **On the app**, is there an `auth_code` in the URL? Was a `POST /auth/session` made? What did
   it answer?
6. **After that**, does `GET /auth/me` with the token answer 200?

Each step has one owner: step 1–2 the client config, 3–4 the server config and provider client,
5 the client hook, 6 the session store.

## Things that look like bugs and are not

- **A reload after sign-in does not sign you in again.** The code was single-use; the app should
  instead be verifying the stored session.
- **A secret change "did nothing".** Secrets are read at boot; a redeploy is required.
- **A preview deployment cannot sign in.** Its origin is not on the allowlist, by design. Add it
  deliberately.
- **The token is not in the URL, and you think it should be.** It must not be. See
  [security.md](security.md).
- **`/auth/me` returns 401 on a token you just got.** Something revoked it, or the service that
  minted it is not the one you are calling (two deployments, two databases).
