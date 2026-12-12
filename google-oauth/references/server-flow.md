# The server flow

`templates/server/` is the reference implementation: `app.mjs` (routes), `oauth.mjs` (provider),
`sessions.mjs` (tokens), `config.mjs` (validation), `store.mjs` (state, with the SQL it stands in
for). This document is the reasoning, so you can adapt it rather than copy it blindly.

## `GET /auth/providers` — before the button is drawn

The UI asks this instead of offering a button that leads to a provider error page:

```json
{"providers":[{"id":"google","label":"Google","available":true}],"configured":true}
```

`available: false` is a state the UI shows ("sign-in is not set up on this deployment yet"), not
a failure the user discovers after leaving the app. List a planned provider as
`available: false` rather than omitting it, so a feature does not appear from nowhere one day.

## `GET /auth/google/start` — mint state, redirect

1. If no client is configured, answer `503 {error:"google_not_configured"}`.
2. Validate `?redirect=` against the origin allowlist. Default to the first allowed origin when
   the parameter is absent.
3. Mint `state` — 24 random bytes, base64url. A 32-character base64url value.
4. Store `(state, app_redirect, provider, expires_at = now + 10 min)`. The row is single use.
5. Redirect to the provider's authorization URL with `response_type=code`, `scope=openid email
   profile`, `state`, and Google's `access_type=online` and `prompt=select_account`.

`access_type=online` issues no refresh token: this flow signs a person in, it does not hold a
durable grant to act as them later. `prompt=select_account` is what makes a shared browser show
the account chooser rather than silently reusing the last account.

## `GET /auth/google/callback` — the only endpoint Google calls

**Consume the state in one statement.** Not a select followed by an update: two concurrent
callbacks must not both find the row.

```sql
update login_states set consumed_at = now()
where state = $1 and consumed_at is null and expires_at > now()
returning app_redirect
```

A row written by an older deployment must not skip today's allowlist, so re-check
`isAllowedRedirect(app_redirect)`.

Then:

1. **Exchange the code server-to-server** with the client secret. `POST` form-encoded
   `code`, `client_id`, `client_secret`, `redirect_uri`, `grant_type=authorization_code`.
2. **Check the `id_token`.** Decode the payload (no signature verification — you did not sign it)
   and require `iss === "https://accounts.google.com"` and `clientId ∈ aud`. This is a
   cross-check, not identity.
3. **Fetch the profile** from `https://openidconnect.googleapis.com/v1/userinfo` with
   `Authorization: Bearer <access_token>`. Identity comes from here, over TLS, not from an
   unsigned claim.
4. **Require `email_verified === true`.** Anything else is a refusal.
5. **Upsert the user** on `(provider, provider_sub)` — Google's `sub`, never the email.
6. **Mint a one-time `auth_code`** (60 s, single use) and redirect to
   `<app_redirect>?auth_code=<code>`.

Every failure redirects to the app with `?auth_error=<reason>` — never an error page on the
service, because the person is looking at the app.

## `POST /auth/session` — swap the code for a token

POST, deliberately: a `GET` could be triggered by an `<img src>` or a link preview, which would
turn a stolen code into a token without the page ever reading the response.

Consume the code exactly once, mint a 32-byte token, store `sha256(token)`, and return
`{token, expiresAt, user}`.

## `GET /auth/me` and `POST /auth/logout`

`/auth/me` is one query: hash the bearer token, join to the user, reject expired or revoked.
`/auth/logout` revokes and answers `204` even for an unknown token — telling a caller that a token
was not valid is a way to test tokens.

## Why opaque tokens and not a JWT

A JWT lets clients verify without calling the service, at the cost of revocation: a stolen token
stays valid until it expires, and "sign out everywhere" needs a blocklist that has to be
consulted anyway. A lookup per request buys exact revocation and leaks nothing by decoding.

## The SQL these functions stand in for

```sql
create table if not exists users (
  id text primary key,
  email text not null,
  email_verified boolean not null default false,
  name text, picture text,
  provider text not null,
  provider_sub text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (provider, provider_sub)
);

create table if not exists sessions (
  id text primary key,              -- sha256(token), hex
  user_id text not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  user_agent text
);

create table if not exists login_states (
  state text primary key,
  app_redirect text not null,
  provider text not null default 'google',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);

create table if not exists login_codes (
  code text primary key,
  user_id text not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);
```

Apply it on boot with `create … if not exists` and nothing destructive: a migration an operator
must remember to run is a migration that will be forgotten. Sweep expired rows on a schedule,
not on the request path.
