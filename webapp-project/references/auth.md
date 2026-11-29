# Authentication

Sessions, route protection, tenant membership and role checks with **Better Auth** — where each piece lives and what must never be trusted.

Better Auth owns credential storage, session cookies, OAuth handshakes and email verification. The application owns authorisation: who may do what, inside which organisation.

## Pieces

| File | Responsibility |
| --- | --- |
| `src/server/auth/index.ts` | `betterAuth({...})` — database adapter, providers, session config, plugins. Server-only. |
| `src/server/auth/client.ts` | `createAuthClient()` — browser helpers (`signIn`, `signUp`, `signOut`, `useSession`). |
| `src/server/auth/providers.ts` | Builds the provider map from validated env; a provider exists only if both its values exist. Server-only. |
| `src/server/auth/providers.meta.ts` | Client-safe provider catalogue (ids, labels, scopes) — no env, no `server-only`, so a Client Component may import it. |
| `src/app/api/auth/[...all]/route.ts` | Mounts the auth handler (`GET`/`POST`) at `/api/auth/*`. |
| `src/server/auth/session.ts` | `getSession()`, `requireSession()`, `requireMembership()`, `requireRole()`. |
| `src/app/(dashboard)/layout.tsx` | The route gate: calls `requireSession()`, which redirects anonymous traffic. No middleware — see "Route protection". |

Rules: the server modules import `server-only`. The client module never imports the server one, and `providers.meta.ts` exists precisely so UI code can list providers without pulling environment validation into the bundle.

## Data model

| Table | Purpose | Notes |
| --- | --- | --- |
| `user` | Identity | Email unique; `emailVerified` gates sensitive actions. |
| `session` | Active sessions | Token hashed, `expiresAt`, `ipAddress`, `userAgent`. |
| `account` | Credentials + OAuth links | One row per provider per user; provider secrets never stored here. |
| `verification` | Tokens for verify/reset | Single use, short TTL. |
| `organisation` | Tenant | Created during onboarding. |
| `member` | `(userId, organisationId, role)` | The authorisation table. |
| `invitation` | Pending invites | Tokenised, expiring, role-bound. |

Roles: `owner` > `admin` > `member`. A user may belong to many organisations with different roles; the role is resolved per request from the `member` row, never cached in the cookie.

## Configuration

| Setting | Value | Why |
| --- | --- | --- |
| `secret` | `env.BETTER_AUTH_SECRET` | 32+ random bytes; signs cookies and tokens. |
| `baseURL` | `env.BETTER_AUTH_URL` | Must equal the public origin exactly. |
| `trustedOrigins` | app origin (+ preview origins explicitly) | CSRF protection for server actions and callbacks. |
| `session.expiresIn` | 7 days | Balance between safety and re-login friction. |
| `session.updateAge` | 1 day | Sliding refresh without a write per request. |
| `advanced.useSecureCookies` | `true` in production | `Secure` + `SameSite=Lax` by default. |
| `emailAndPassword` | enabled, `minPasswordLength: 12`, verification required | Verification before creating a tenant. |
| `socialProviders` | from `providers.ts` | Only complete provider pairs are registered. |
| `plugins` | `organization()` (and others as needed) | Membership, invitations, active-org switching. |

Cookie flags that must not change: `httpOnly`, `secure` (prod), `sameSite=lax`, `path=/`. Changing the cookie name without a migration signs everyone out — sometimes acceptable, never accidental.

## Flows

### Email + password

1. `POST /api/auth/sign-up/email` → user row created, verification email sent.
2. User clicks the verification link (`/verify?token=...`) → `emailVerified` set.
3. First sign-in with no organisation → onboarding at `/onboarding`, which creates `organisation` + `member(role: "owner")`.
4. Redirect to `/[orgSlug]`.

### OAuth

1. `signIn.social({ provider })` → Better Auth stores `state` + PKCE verifier, redirects to the provider.
2. Provider returns to `/api/auth/callback/<provider>` with `code` + `state`.
3. Better Auth verifies `state`, exchanges the code, upserts `user` + `account`.
4. New user → onboarding; existing user → last active organisation.

Provider-specific setup, scopes and error diagnosis live in `auth-oauth-providers.md`.

### Sign-out

`signOut()` clears the cookie and deletes the `session` row server-side, so a stolen cookie stops working immediately. Sign-out must also invalidate the client session query (`queryKeys.session.current()`); otherwise the header keeps a stale avatar.

## Route protection

Two layers, and the second is the only one that authorises:

| Layer | Check | Purpose |
| --- | --- | --- |
| Layout (`(dashboard)/layout.tsx`) | `requireSession()` | Redirect anonymous traffic to `/sign-in?next=<path>` before rendering the protected tree. |
| Action / route handler | `requireSession()` + `requireMembership()` + `requireRole()` | The only layer that may authorise a mutation. |

There is **no middleware**: a matcher-based guard drifts from the route table and misses newly added segments, whereas a layout cannot protect a segment it does not wrap. The layout redirect is therefore an optimisation, not a security boundary — a Server Action can be invoked directly without ever rendering the layout, so every mutation re-checks server-side.

Redirect targets must be validated as relative paths — an attacker-supplied `next=https://evil.example` is an open redirect.

## Authorisation helpers

```ts
export async function requireMembership(orgSlug: string) {
  const session = await requireSession();          // throws AuthError → redirect
  const membership = await findMembership(session.user.id, orgSlug);
  if (!membership) notFound();                     // 404, not 403
  return { session, membership };
}

export async function requireRole(orgSlug: string, role: Role) { /* capability check */ }
```

| Situation | Response | Reason |
| --- | --- | --- |
| No session | 302 → `/sign-in?next=…` | Recoverable |
| Session, not a member | 404 | Do not confirm the tenant exists |
| Member, insufficient role | 403 | The resource is known, the action is not allowed |
| Member, wrong tenant id in payload | 404 | Mismatch is indistinguishable from absence |

Capabilities map roles to permissions in one table (`canManageBilling`, `canInviteMembers`, `canDeleteProject`). UI visibility uses the same table, but the server check is authoritative.

## Session access

| Context | How to read the session |
| --- | --- |
| Server Component | `await getSession()` from `src/server/auth/session.ts` |
| Server Action / route handler | Same helper; never trust a user id from the request body |
| Client Component | `useSession()` from the auth client — display only, never authorisation |
| Outside a request (scripts, workers) | Call the auth API with an explicit context; do not fabricate a session |

Do not cache a session in a module-level variable; it will leak between users.

## Multi-tenancy and auth

- The active organisation comes from the URL (`/[orgSlug]/…`), and membership is checked on every request — never from a cookie alone.
- Switching organisations changes the URL; it does not mutate a shared server value.
- Invitations carry `organisationId`, `role` and `email`; accepting binds the invited email only.
- Removing a member deletes the `member` row and revokes their sessions for that organisation's scope.

## Security notes

- Passwords: hashed by Better Auth (scrypt), minimum 12 characters, breached-password check optional but recommended.
- Rate limit sign-in, sign-up, reset and invite endpoints by IP + identifier.
- Do not reveal whether an email exists ("If that address is registered, a link is on the way").
- Reset tokens are single-use and short-lived; they are hashed at rest.
- Rotate `BETTER_AUTH_SECRET` only as a maintenance action — it invalidates every session.
- Keep `trustedOrigins` tight: no wildcard previews in production.

## Testing auth

| Test | Level |
| --- | --- |
| `requireMembership` returns 404 for an outsider | Integration (real DB) |
| `requireRole` rejects `member` for `admin` action | Integration |
| Sign-in form shows the invalid-credentials message | Component (mocked client) |
| Sign-up → verify → onboarding → dashboard | e2e |
| OAuth round-trip | e2e against a mock provider, or a manual checklist per provider |

Never disable auth checks in test builds; stub the session resolver instead.

## Alternatives and trade-offs

| Option | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| Better Auth (this template) | Own your data: users and sessions in your Postgres; email+password, OAuth, 2FA, passkeys, organisations and Stripe plugins in one library; no per-MAU fee | You operate it — migrations, secret rotation, email delivery; a younger project than Auth.js | You want sessions in your own database and no vendor dependency. |
| Auth.js (NextAuth) | The de-facto Next.js default, huge provider list, database or JWT sessions | Callback-style config is fiddly for credentials flows; organisations, 2FA and billing are not included; session shape differs per strategy | You need a well-trodden OAuth-only login and nothing more. |
| Clerk | Hosted UI, prebuilt components, organisations and roles out of the box, fast to ship | Per-MAU pricing that punishes success; user data lives with a vendor; migrating away means re-creating every account | Time-to-market beats data ownership, typically an early startup. |
| Supabase Auth | Auth colocated with Postgres and row-level security, generous free tier | RLS becomes the authorisation model, which is a different mental model from the helper functions here; tight coupling to Supabase | You already run Supabase and want RLS to be the isolation boundary. |
| WorkOS / Auth0 | Enterprise SSO (SAML, SCIM), directory sync, compliance paperwork | Real cost, an external dependency for the login path | You are selling to enterprises that demand SAML on day one. |
| Roll your own | Total control | You will reimplement session fixation, CSRF, password hashing and reset tokens — and get one of them wrong | Essentially never. |

The reason this template does not use a hosted provider is tenant isolation: because sessions live in the same Postgres as `memberships`, authorisation can be a single join, and there is no window where a vendor's view of a tenant disagrees with ours. `requireSession`, `requireRole` and `requireOrganisationAccess` read that join.

The cost is real and should be stated plainly: you own password reset email deliverability, secret rotation and the upgrade path. If none of that is interesting, Clerk removes the work — but plan the exit before you take it, because account migration is the part that hurts.

The helper shape survives a provider swap better than the provider does: keep every page and action calling `requireSession` / `requireRole` / `requireOrganisationAccess`, and confine the replacement to `src/server/auth/*`. Anything that reads the provider's SDK directly in a page will need rewriting.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Infinite redirect loop | A sign-in page is rendered inside the `(dashboard)` layout, so `requireSession()` redirects to itself | Keep auth pages in the `(auth)` route group, which has no session guard. |
| Cookie not set behind a proxy | `BETTER_AUTH_URL` ≠ public origin | Align the value; ensure `X-Forwarded-Proto`. |
| 401 immediately after sign-in | Mismatched cookie domain or `Secure` on http | Use `http://localhost:3000` locally, https in prod. |
| Session lost on deploy | Secret changed | Rotate deliberately and accept re-login. |
| `Untrusted origin` | Missing entry in `trustedOrigins` | Add the exact origin. |
| Header shows stale user | Session query not invalidated | Invalidate `queryKeys.session.current()` on sign-in/out. |

## Related references

- `subscriptions-and-tagging.md` — extends this document's role/permission pattern with entitlements: a role answers "may this user act on this resource," an entitlement answers "does this user's plan include this capability," and the two checks compose rather than one standing in for the other.
- `email.md` — the verification and password-reset transport this document assumes exists; it does not yet, which is why `requireEmailVerification` is `false` in `src/server/auth/index.ts`.
- `audit-logging.md` — role changes and member removal are exactly the "privileged action" this document says must be audited, with no table behind that word until that document is implemented.
