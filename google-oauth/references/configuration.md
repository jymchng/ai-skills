# Configuration: read it once, validate it at boot

Three values decide whether the service is safe, and each has a wrong default that "works" — the
service starts, serves, and is quietly exploitable. So they are read in one function, validated,
and a misconfiguration refuses to start.

| Variable | What it is | Wrong default |
| - | - | - |
| `AUTH_PUBLIC_URL` | The bare origin the service is served from; the callback URI is built from it | Not an origin, or differs from the registered URI → `redirect_uri_mismatch` |
| `AUTH_ALLOWED_ORIGINS` | Comma-separated origins that may start a sign-in and read its tokens | Empty or `*` → any site can receive a token |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | The OAuth client pair | One set, one missing → hidden behind "not configured" |

Optional: `AUTH_STATE_TTL_MS` (default 10 min), `AUTH_CODE_TTL_MS` (60 s),
`AUTH_SESSION_TTL_MS` (30 days), `PORT`.

## The rules

- **An origin is a bare origin.** `https://app.example.com/path`, `?query` and `#hash` are
  rejected: accepting them would let a redirect target through a check that looked like an origin
  allowlist.
- **Normalise before comparing.** Lowercase, no trailing slash. `https://X.app/` and
  `https://x.app` are the same origin to every browser and were not to the first version of this
  check.
- **An empty allowlist is a boot error.** Without it, every sign-in could return a token to any
  site that asks.
- **Half a client is a typo, not a configuration.** `GOOGLE_CLIENT_ID` without
  `GOOGLE_CLIENT_SECRET` must fail loudly rather than hide behind a polite "not available yet".
- **No client is a legitimate state.** The service starts, `/auth/providers` reports
  `available: false`, and the UI shows a disabled control with the reason — it does not send
  anyone to a Google error page.

## Comparing redirect targets

The check is on the parsed **origin**, not a string prefix:

```js
// Wrong: accepts https://app.example.com.evil.test
target.startsWith("https://app.example.com")

// Right: compares origins
new URL(target).origin === "https://app.example.com"
```

This one line is the difference between an allowlist and decoration. Test it explicitly with a
suffix-domain target.

## Re-check what you stored

The redirect target is validated when the flow starts **and again** when the callback lands. A
row written by an older deployment must not become a way to skip today's allowlist.

## Behind a proxy

If TLS terminates in front of the service, the request's protocol is not what the user's browser
saw. Build every external URL from `AUTH_PUBLIC_URL` rather than from the incoming request, so a
misconfigured proxy cannot produce a wrong `redirect_uri`.
