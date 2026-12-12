# Creating the Google OAuth client

Do this once per environment (local, staging, production) or once with multiple redirect URIs.
Google's console labels and the console UI change; the fields below are stable.

## The client

1. Google Cloud Console → **APIs & Services** → **Credentials** → **Create credentials** →
   **OAuth client ID**.
2. Application type: **Web application**. Do not choose "Desktop" or "Android": they use a
   different, secret-less flow, and the redirect rules differ.
3. **Authorised redirect URIs** — add exactly the URI your service builds:
   `<AUTH_PUBLIC_URL>/auth/google/callback`.

   ```
   https://auth.example.com/auth/google/callback
   http://localhost:8080/auth/google/callback      # local development
   ```

   Google compares this string exactly. A trailing slash, `http` where you registered `https`,
   a different port, or a different host produces `redirect_uri_mismatch` **after** the user has
   already consented, which is the worst place to discover it. The URI is derived from
   `AUTH_PUBLIC_URL` in the template, so changing one means changing the other.
4. **Authorised JavaScript origins** are not required. The callback is a server-side redirect,
   not a browser `fetch`. Adding one does nothing for this flow.
5. Copy the **client id** and **client secret**. A web client id ends in
   `.apps.googleusercontent.com`; a secret begins `GOCSPX-`. If you have them reversed, the
   failure is `invalid_client` after consent.

## The consent screen

Before the client can be used, the project needs an OAuth consent screen:

- **User type**: "External" for consumer Google accounts; "Internal" restricts sign-in to your
  Workspace organisation.
- **Scopes**: `openid`, `email`, `profile`. These are non-sensitive; sensitive scopes need
  verification before use outside test users.
- **Test users**: while the app is in "Testing", only listed test users can sign in. This is a
  common cause of "consent never appears" for a colleague.

## Storing the secret

Keep it on the server, in the host's secret mechanism:

- A platform secret (for example `wasmer app secret create GOOGLE_CLIENT_SECRET …`), read at
  boot.
- A `.env` file that is git-ignored, for local development.

Never: in a bundle, in `NEXT_PUBLIC_*`/`VITE_*` variables, in the repository, in a screenshot,
or under an `env:` block that shadows a platform secret of the same name. On most platforms a
secret change is **inert until redeploy** — the process reads it at boot.

## Verifying without a browser

The service's own health endpoint is the cheapest check that the credentials were picked up:

```bash
curl -s "$AUTH_PUBLIC_URL/health"      # {"ok":true,"google":"configured",...}
curl -s "$AUTH_PUBLIC_URL/auth/providers"
# {"providers":[{"id":"google","label":"Google","available":true},...],"configured":true}
```

`"available":false` means the process started without a client, which is a state, not a crash.
Then the round trip itself:

```bash
curl -s -o /dev/null -w '%{redirect_url}\n' \
  "$AUTH_PUBLIC_URL/auth/google/start?redirect=https://app.example.com"
```

This must print an `https://accounts.google.com/o/oauth2/v2/auth?...` URL. If it returns JSON,
the `redirect` was not on the allowlist (400) or Google is not configured (503).
