# Security

Authentication, authorization, tenant isolation and the OWASP-mapped controls an API or full-stack TypeScript application needs, with the failure each control prevents.

Default posture: deny by default, validate on the server, and never let the client decide who the user is, what tenant they are in, or what they may do.

## Authentication

Support only the mechanisms the application needs, and use established implementations. Do not invent a protocol, a token format or a password scheme.

| Mechanism | Use it when | Notes |
| --- | --- | --- |
| Server-side session (opaque id in a cookie) | A browser app on one origin | Revocable instantly; simplest correct default for first-party web apps |
| Short-lived JWT access token + rotating refresh token | Multiple clients or services, an external identity provider | Verify, do not merely decode; refresh tokens are stored hashed and rotated on use |
| OAuth 2.0 / OpenID Connect | Sign in with an identity provider, third-party access | Authorization Code with PKCE; validate `state`; use a maintained client library |

If a maintained library cannot cover the provider and you have to implement the flow yourself, follow `references/oauth-pkce.md` — it carries the verifier/state storage rules, refresh rotation, and the token-endpoint error table.
| API keys | Machine access to your API | 256-bit random value, shown once, stored as a hash, prefixed for leak scanning, scoped and revocable |
| Service-to-service credentials | Internal calls | Short-lived tokens or mutual TLS; never a shared static secret in a repo |
| WebAuthn / passkeys | Phishing-resistant user login | Offer as a primary or second factor where the audience supports it |

Hosted or library-backed identity (an IdP, or a maintained auth library) beats hand-rolled in almost every case; the exceptions are strict data-residency or cost constraints, and then you still use maintained primitives.

### Passwords

| Rule | Detail |
| --- | --- |
| Hash with Argon2id | OWASP's Password Storage Cheat Sheet baseline (confirmed 2026-11-29): at least 19 MiB memory, 2 iterations, parallelism 1. Tune upward to what your hardware tolerates at your login rate. Libraries seen on npm: `@node-rs/argon2` 2.2.2, `argon2` 0.45.2 |
| Fallbacks | scrypt, or bcrypt only for legacy systems (72-byte input limit) |
| Never | Plaintext, reversible encryption, unsalted or fast hashes (MD5, SHA-1, bare SHA-256) |
| Reset tokens | Random, single use, short-lived, stored hashed; invalidate sessions after a reset |
| Enumeration | Same response and similar timing for "unknown email" and "wrong password"; "if the address is registered, a link is on the way" |
| Abuse | Rate-limit by account and by IP; lock out slowly, not permanently (permanent lockout is a denial-of-service tool) |
| Logging | Never log a password, a reset token or a full authorization header |

### Verifying tokens

```ts
// The three code blocks below are one module; these imports serve all of them.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { BlockList } from "node:net";
import { resolve, sep } from "node:path";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";

// --- Access tokens: verify issuer, audience, expiry and algorithm; then parse the claims. ---

const ClaimsSchema = z.object({
  sub: z.uuid(),
  tenant_id: z.uuid(),
  scope: z.string().default(""),
});

export interface Principal {
  readonly userId: string;
  readonly tenantId: string;
  readonly scopes: ReadonlySet<string>;
}

export interface TokenConfig {
  readonly issuer: string;
  readonly audience: string;
  readonly jwksUrl: URL;
}

export function createTokenVerifier(config: TokenConfig) {
  const jwks = createRemoteJWKSet(config.jwksUrl); // cached, rotates with the issuer
  return async (token: string): Promise<Principal> => {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: config.issuer,
      audience: config.audience,
      algorithms: ["RS256", "ES256"], // an allowlist: never accept `none` or an unexpected family
      clockTolerance: 5,
    });
    const claims = ClaimsSchema.parse(payload);
    return {
      userId: claims.sub,
      tenantId: claims.tenant_id,
      scopes: new Set(claims.scope.split(" ").filter((scope) => scope.length > 0)),
    };
  };
}
```

`jose` 6.2.18 (npm, 2026-11-29). Always pin the algorithm list, issuer and audience; a token valid for another audience is a different system's token. The token carries identity claims only; permissions are decided server-side per request. Never put secrets or authorization decisions the client can alter in a token it can read.

## Authorization

Authentication says who. Authorization says what they may do, on this resource, now. Enforce it server-side, close to the protected operation, in one policy function rather than scattered inline role comparisons.

| Level | Question | OWASP API name |
| --- | --- | --- |
| Object | May this principal touch this specific row? | Broken Object Level Authorization (API1) |
| Function | May this principal call this operation at all? | Broken Function Level Authorization (API5) |
| Property | May this principal read or set this field? | Broken Object Property Level Authorization (API3) |

```ts
// --- Authorization: one policy function, called next to the protected operation. ---

export type Action = "project:read" | "project:write";

export class AuthorizationError extends Error {
  constructor(readonly kind: "forbidden" | "not_found") {
    super(kind);
  }
}

export function authorize(
  principal: Principal,
  action: Action,
  resource: { readonly tenantId: string },
): void {
  // Another tenant's row is indistinguishable from a missing row.
  if (resource.tenantId !== principal.tenantId) throw new AuthorizationError("not_found");
  if (!principal.scopes.has(action)) throw new AuthorizationError("forbidden");
}
```

| Rule | Why |
| --- | --- |
| Deny by default; list what is allowed | A missing rule must fail closed |
| Check after loading the resource, before acting on it | You need the row's tenant and owner to decide |
| Order: identity, tenant, role or scope, resource | Checking the resource first leaks its existence |
| Property allowlists in input schemas (no mass assignment) | `PATCH` bodies parsed with a strict schema cannot set `role` or `tenantId` |
| Output DTOs are allowlists | See `typescript-standards.md` |
| Never trust the client for tenant, user id, role or price | Take them from the verified session or the database |
| Test the negative cases | Unauthenticated, wrong tenant, insufficient scope, expired token |

### Multi-tenancy

| Rule | Detail |
| --- | --- |
| Tenant identity is established server-side | From the verified token or session; a client-supplied tenant id is a hint to validate against membership, never a source of truth |
| Every data-access function takes the tenant | See `persistence.md` |
| Cross-tenant access returns `404` | Do not confirm another tenant's row exists |
| Background jobs carry the tenant explicitly | A job has no session; pass and re-check the tenant id |
| Test it | For each repository function and each route: a request authenticated as tenant A for tenant B's resource must fail |

## Browser applications

| Threat | Controls |
| --- | --- |
| XSS | Frameworks escape by default; never render untrusted HTML without a sanitizer (`DOMPurify` 3.5.0 on npm when checked); Content Security Policy that blocks inline script where the framework allows nonces; avoid `dangerouslySetInnerHTML` and `innerHTML` |
| CSRF | `SameSite=Lax` (or `Strict`) cookies, an anti-CSRF token or origin check for state-changing requests that rely on cookies; token-in-header APIs are not CSRF-prone |
| Session cookies | `HttpOnly`, `Secure`, `SameSite`, a narrow `Path`, `__Host-` prefix where possible |
| Token storage | Prefer an `HttpOnly` cookie over `localStorage`; script-readable tokens are one XSS away from theft |
| CORS | Allowlist exact origins; never reflect the `Origin` header or combine `*` with credentials |
| Clickjacking | `frame-ancestors` in CSP (and `X-Frame-Options` as a fallback) |
| Open redirects | Redirect targets are relative paths or an allowlisted origin |
| Third-party scripts | Each needs CSP entries, subresource integrity where possible, and a reason |

Fastify plugins on npm at check time (2026-11-29): `@fastify/helmet` 13.2.0, `@fastify/cors` 11.4.3, `@fastify/cookie` 11.1.5, `@fastify/csrf-protection` 8.0.2, `@fastify/rate-limit` 11.3.0.

## OWASP mapping

Both lists were checked on 2026-11-29 against saved copies of OWASP's own list pages (names and order as published; the 2025 edition adds Software Supply Chain Failures and Mishandling of Exceptional Conditions). Map each category to a control you can point at in the code and the tests.

| OWASP Top 10:2025 | Control in this skill |
| --- | --- |
| A01 Broken Access Control (includes SSRF) | The policy function, tenant-scoped queries, cross-tenant tests, outbound URL guard below |
| A02 Security Misconfiguration | Validated config, security headers, no debug endpoints or default credentials in production, least-privilege runtime and database roles |
| A03 Software Supply Chain Failures | Lockfile, frozen installs, dependency review, `pnpm audit`, pinned CI actions; see `tooling-dependencies.md` and `build-release-ci.md` |
| A04 Cryptographic Failures | Argon2id, TLS everywhere, `crypto.randomBytes` for secrets, no custom crypto |
| A05 Injection | Parameterised queries, schema validation, no `eval`/`Function`, no shell string concatenation (use `execFile` with an argument array) |
| A06 Insecure Design | Threat-model per feature; authorization and tenant rules specified before code |
| A07 Authentication Failures | Rate limits, session invalidation, MFA option, enumeration-safe responses |
| A08 Software or Data Integrity Failures | Verify webhook signatures and artefact provenance; no unsafe deserialization of untrusted data |
| A09 Security Logging and Alerting Failures | Structured audit events for authentication and privileged actions; alerts on anomalies; no secrets in logs |
| A10 Mishandling of Exceptional Conditions | One error mapper, fail closed on error, timeouts, no information in error bodies, tests for failure paths |

| OWASP API Security Top 10:2023 | Control in this skill |
| --- | --- |
| API1 Broken Object Level Authorization | Object-level check in every handler; tenant-scoped repositories |
| API2 Broken Authentication | Verified tokens, rate limits, no custom auth |
| API3 Broken Object Property Level Authorization | Strict input schemas, allowlist output DTOs |
| API4 Unrestricted Resource Consumption | Body size, pagination caps, timeouts, rate limits, concurrency bounds |
| API5 Broken Function Level Authorization | Scope/role check per operation, admin routes separately protected |
| API6 Unrestricted Access to Sensitive Business Flows | Rate limits and checks on flows like sign-up, checkout, invites; bot controls where abuse is plausible |
| API7 Server Side Request Forgery | Outbound allowlist and address checks |
| API8 Security Misconfiguration | As A02 |
| API9 Improper Inventory Management | One documented API surface per version; retire old versions; no forgotten debug or staging routes |
| API10 Unsafe Consumption of APIs | Validate every upstream response with a schema; timeouts; treat third-party data as untrusted |

## Concrete controls

```ts
// --- Secrets and signatures. ---

export function newApiKey(): { readonly secret: string; readonly storedHash: string } {
  const secret = randomBytes(32).toString("base64url"); // shown once, never stored
  return { secret, storedHash: createHash("sha256").update(secret).digest("hex") };
}

export function verifyWebhookSignature(rawBody: Buffer, signatureHex: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const given = Buffer.from(signatureHex, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// --- Outbound requests (SSRF): https only, public addresses only. ---

const nonPublic = new BlockList();
nonPublic.addSubnet("10.0.0.0", 8, "ipv4");
nonPublic.addSubnet("172.16.0.0", 12, "ipv4");
nonPublic.addSubnet("192.168.0.0", 16, "ipv4");
nonPublic.addSubnet("127.0.0.0", 8, "ipv4");
nonPublic.addSubnet("169.254.0.0", 16, "ipv4"); // link-local, includes cloud metadata
nonPublic.addSubnet("::1", 128, "ipv6");
nonPublic.addSubnet("fc00::", 7, "ipv6");
nonPublic.addSubnet("fe80::", 10, "ipv6");

export async function assertPublicHttpsUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== "https:") throw new Error("only https URLs are allowed");
  const addresses = await lookup(url.hostname, { all: true });
  for (const entry of addresses) {
    if (nonPublic.check(entry.address, entry.family === 6 ? "ipv6" : "ipv4")) {
      throw new Error("destination is not a public address");
    }
  }
  return url; // the connection must still be pinned to a checked address; see below
}

// --- Filesystem: resolve, then prove the result is still inside the root. ---

export function resolveInside(root: string, untrusted: string): string {
  const base = resolve(root);
  const full = resolve(base, untrusted);
  if (full !== base && !full.startsWith(base + sep)) throw new Error("path escapes the root");
  return full;
}
```

These compile under the strict set with `jose` 6.2.18 and Zod 4.6.7. They were also run (2026-11-29) against: a tampered, wrong-length and wrong-secret webhook signature; `http://`, `127.0.0.1` and `169.254.169.254` URLs (all rejected); `../` and absolute paths (rejected); and a cross-tenant and an insufficient-scope principal (correct error kind each). Token verification against a live JWKS endpoint was not exercised here.

Known limits of these samples, which the production versions must address:

| Sample | Gap | Remedy |
| --- | --- | --- |
| `assertPublicHttpsUrl` | Checks the address at lookup time, then the HTTP client resolves again (DNS rebinding); redirects can hop to a private address | Connect to the checked address (custom `lookup`/dispatcher), disable or re-check redirects, prefer an allowlist of hosts |
| `resolveInside` | Does not resolve symlinks | `realpath` the result and compare again, or open with a no-follow strategy |
| `verifyWebhookSignature` | Does not check a timestamp | Include the provider's timestamp in the signed payload and reject stale deliveries |
| `createRemoteJWKSet` | Trusts whatever URL it is given | Take the JWKS URL from configuration you control, not from the token |

Other controls, one line each: set a `bodyLimit` and header/request timeouts; rate-limit authentication and expensive endpoints (see `async-concurrency.md` for bounds); keep upload handling to size limit, MIME allowlist, random object key, content scanning where relevant, and storage outside the web root; guard against prototype pollution by validating with strict schemas (unknown keys stripped or rejected) and avoiding recursive merges of untrusted objects into plain `{}`; never deserialize untrusted data with a loader that constructs arbitrary types; run the process as a non-root user with a read-only filesystem where possible; give the database role only the privileges it needs.

## Logging and audit

Log security events (login success and failure, permission denials, privileged actions, token and key issuance) as structured records with the principal, tenant, action, resource and request id. Redact tokens, passwords, cookies, authorization headers and personal data at the logger (pino `redact` paths). Audit logs are append-only and separately retained; they are evidence, not debugging output.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| A user can read another tenant's record by changing an id | Lookup by id without the tenant | Make the tenant a required repository argument; add the cross-tenant test |
| JWT accepted from the wrong service | No `audience` (or `issuer`) check | Pass both to the verifier and test a token with a different audience |
| `alg: none` or algorithm confusion accepted | Algorithm not pinned | Provide an explicit `algorithms` allowlist |
| Login timing reveals which emails exist | Early return when the user is missing | Verify against a dummy hash for unknown users |
| API key found in a log | Logged an authorization header | Redact at the logger; rotate the key |
| Webhook replays succeed | No timestamp or event-id deduplication | Reject stale timestamps; dedupe on event id |
| SSRF reaches the cloud metadata address | URL guard only checks the hostname string | Resolve and check addresses, pin the connection, re-check redirects |
| CORS allows any site with credentials | `Origin` reflected | Exact-origin allowlist |
| Unexpected 500s expose a stack trace | Default error handler in production | Own the error mapper (see `backend-api.md`) |

## Related references

- `typescript-standards.md` — validation at every boundary and allowlist DTOs.
- `backend-api.md` — the error model, request limits and webhook handling these controls plug into.
- `persistence.md` — tenant-scoped data access and parameterised queries.
- `async-concurrency.md` — resource-consumption limits, timeouts and queue safety.
- `tooling-dependencies.md`, `build-release-ci.md` — supply-chain and CI security gates.
- `mcp-servers.md` — security specific to MCP tool servers.
- `frontend.md` — client-side counterparts of the browser controls.
