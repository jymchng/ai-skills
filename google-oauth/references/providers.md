# Adding a second provider without a rewrite

The template is shaped so GitHub, Microsoft, Apple or an internal IdP is an addition, not a
rewrite. Everything provider-specific is a descriptor; everything hard — state, the code
exchange, the session mint, the one-time hand-off — is shared and already tested.

## What a descriptor holds

| Field | What it is |
| - | - |
| `label` | What `/auth/providers` and the UI call it |
| `authorizeUrl` | Where the browser is sent |
| `tokenUrl` | The server-to-server exchange endpoint |
| `userinfoUrl` | Where the profile comes from, with the access token |
| `scope` | What to ask for (`openid email profile` for OIDC providers) |
| `issuer` | The expected `iss`, checked on the `id_token` |
| `authorizeParams` | Provider-specific extras |
| `identity(profile)` | Turn the userinfo response into `{subject, email, emailVerified, name, picture}` |

The `identity()` function is where a provider's quirks live, and it must **fail closed**:

```js
// GitHub, for example: an email is only verified when the API says so explicitly for that address.
identity(profile) {
  return {
    subject: String(profile.id ?? ""),
    email: typeof profile.email === "string" ? profile.email : "",
    emailVerified: profile.email_verified === true,   // never "probably fine"
    name: typeof profile.name === "string" ? profile.name : null,
    picture: typeof profile.avatar_url === "string" ? profile.avatar_url : null,
  };
}
```

Providers differ more than the descriptor suggests; check each before trusting it:

| Provider | Things that differ |
| - | - |
| Google | `iss` is `https://accounts.google.com`; `email_verified` is a real boolean |
| GitHub | Not OIDC by default; the user endpoint's `email` may be `null` and the verified address comes from `/user/emails`; no `id_token` unless you ask for OIDC |
| Microsoft | `iss` is tenant-specific (`https://login.microsoftonline.com/<tid>/v2.0`); `aud` may be the client id or the resource |
| Apple | The client secret is a short-lived JWT you must generate; the name is only returned on first consent; it uses `form_post` by default |

## What changes in the server

1. One route pair per provider:
   `/auth/<provider>/start` and `/auth/<provider>/callback`, both calling the same
   `completeCallback(fail, {code, state})` with the provider's descriptor.
2. The `state` row already stores `provider`; check it on the callback so a state minted for one
   provider cannot complete another.
3. `/auth/providers` gains an entry, `available` only when that provider is really configured.
4. `users` already keys on `(provider, provider_sub)`, so one person may hold several rows. If
   you want them treated as one account, add an explicit linking flow — never merge on email
   alone, which is the account-takeover bug this design avoids.

## What changes in the client

Nothing, if the sign-in URL is parameterised by provider:

```ts
signInUrl(authUrl, "google", returnTo);
signInUrl(authUrl, "github", returnTo);
```

The callback parameters (`auth_code`, `auth_error`) and every refusal sentence are shared. Add a
sentence only for a reason the new provider can produce that Google cannot.

## What does not change

- Single-use `state`, consumed in the reading statement.
- The one-time hand-off code and the POST swap.
- Opaque bearer sessions stored as hashes.
- The origin allowlist gating both CORS and redirect targets.
- Provider errors never reaching the browser.

If a proposed second provider requires changing any of those, the design is wrong, not the
provider.
