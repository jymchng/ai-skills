# Fitting it into an existing app

Read the target project first: its `AGENTS.md`/`CLAUDE.md`, its stack, its host, its existing
auth (if any), and how it stores sessions. Extending an existing flow is almost always better
than adding a second one.

## Find the pieces before writing any

| Question | Why it matters |
| - | - |
| Is there an auth module or hook already? | Reuse its entry point; two sources of truth for "who is signed in" is the bug you will spend a week on |
| Where does the app run? | A static host needs a separate service; a server host can own the callback |
| Is there a database? | Sessions need somewhere to live; without one, the in-memory store loses every session on restart |
| Does TLS terminate in a proxy? | Build external URLs from configuration, not from the incoming request |
| What does the host call a secret? | Platform secret, `.env`, or a worker `secret` binding |
| Which test runner exists? | Port the template's assertions into it rather than adding one |

## By stack

### Next.js (App Router)

- Put the OAuth endpoints in route handlers (`app/auth/google/start/route.ts`,
  `app/auth/google/callback/route.ts`, `app/auth/session/route.ts`), not in server actions: the
  callback is a top-level navigation and needs a real redirect.
- The callback handler must run on the Node runtime if the provider client library needs Node.
- Keep the session cookie `httpOnly`, `secure` in production, `sameSite=lax`, and short-lived, or
  return the bearer token to a client the app owns. For a same-origin app, the cookie is simpler
  than the hand-off; for a cross-origin service, use the bearer token as in the template.
- `redirect` must be a same-origin **path**, validated; an absolute URL is an open redirect.

### Express / Fastify

The template's `app.mjs` maps almost directly. Keep `trust proxy` configured correctly, or the
protocol and host you build URLs from will be wrong.

### Cloudflare Workers / Hono

- There is no filesystem and no long-lived memory: use KV or D1 for states, codes and sessions.
- `node:crypto`'s `randomBytes` is available via the `nodejs_compat` flag; otherwise use
  `crypto.getRandomValues`.
- A secret is a Worker secret binding (`wrangler secret put`), never a `vars` entry.
- The code exchange is an outbound `fetch`; the callback must return a `Response` redirect.

### Bun / Deno

The template runs as-is on Bun. On Deno, the only change is the import of `node:crypto`, which
Deno supports.

### A separate auth service (what the template is)

Best when more than one front end needs sign-in, or when the front end is a static host. The app
then needs only the browser half: navigate to `/auth/google/start`, receive `auth_code`, POST it,
store the token, and send it as a bearer header.

## Replacing an insecure flow

If the app currently does any of these, replace the flow rather than patching it:

| Existing pattern | What to do |
| - | - |
| `response_type=token` / token in the fragment | Move to the code flow; the token currently leaks to every script on the page |
| Token in the callback query string | Move to the one-time code hand-off; the token currently leaks to history and `Referer` |
| `state` compared with `===` but never consumed | Make it a single-use row |
| `email` trusted without `email_verified` | Add the check; fail closed |
| Client secret in a `VITE_*`/`NEXT_PUBLIC_*` variable | Rotate the secret, move the exchange server-side |
| Wildcard CORS on a token endpoint | Replace with the origin allowlist and rotate anything that leaked |
| `localStorage` token read as "signed in" | Add `/auth/me` verification; distinguish revoked from unreachable |

After rotating a leaked secret, confirm the old one no longer works: a Google client secret is
rotatable, and the old value fails the exchange.

## Keep the diff small

- One descriptor for the provider, one shared state/exchange/session path.
- Do not fork the session module per page; the rules belong in one place.
- Do not introduce a dependency for the flow itself; the template has none for a reason.
- If the project already uses an auth library that supports Google, prefer configuring it over
  hand-rolling, and verify it uses the code flow, consumes state, and checks `email_verified`.
  This skill's rules are then the checklist for what the library must be doing.
