# Authentication and authorisation

Applies to the **HTTP** entry only. A stdio server has no authentication: the client that
spawned the process is the trust boundary, so do not run a stdio server on behalf of
someone you would not let run a program as you.

## Model

The server is an OAuth 2.1 **resource server**. It never issues tokens and has no login or
client-registration endpoints. An external authorization server mints access tokens; this
server checks them. It follows the MCP authorization model: validate that the token was
issued **for this server** (audience), and never pass a client's token on to another
service.

## Modes (`AUTH_MODE`)

| Mode   | Behaviour                                                                                  |
| ------ | ------------------------------------------------------------------------------------------ |
| `none` | No token required. Allowed only when `HOST` is a loopback address; startup fails otherwise |
| `jwt`  | Every request to `/mcp` needs `Authorization: Bearer <JWT>`                                |

`jwt` mode requires `JWT_ISSUER`, `JWKS_URI` and `PUBLIC_URL` (the public URL of the MCP
endpoint, for example `https://mcp.example.com/mcp`). Configuration errors name the
variable and never echo its value.

## What is checked on every token

Verified with `jose` against the issuer's JWKS (`createRemoteJWKSet`, keys cached and
refreshed by `jose`):

| Check           | Rule                                                                                 |
| --------------- | ------------------------------------------------------------------------------------ |
| Signature       | Asymmetric algorithms only: RS256/384/512, PS256, ES256/384, EdDSA. `HS*` is refused |
| Issuer          | `iss` equals `JWT_ISSUER`                                                            |
| Audience        | `aud` contains `PUBLIC_URL` exactly; a valid token for another service is refused    |
| Expiry          | `exp` is required and must be in the future (5 seconds of clock tolerance)           |
| Required scopes | Every scope in `REQUIRED_SCOPES` (default `mcp`)                                     |

Scopes are read from the `scope` claim (space separated) or the `scp` array. The caller
identity used for rate limiting and logs is the first present of `client_id`, `azp`, `sub`.

Every verification failure is reported as `invalid_token` with one generic message ("The
access token is invalid or expired."). The reason (expired, wrong issuer, bad signature)
helps an attacker more than a client, so it is not returned. The presented token is never
echoed in a response and is redacted from logs.

## Responses

| Situation                                    | Status | Header                                                                        |
| -------------------------------------------- | ------ | ----------------------------------------------------------------------------- |
| Missing, malformed, expired or invalid token | 401    | `WWW-Authenticate: Bearer error="invalid_token", ... resource_metadata="..."` |
| Token lacks a scope required for the request | 403    | `WWW-Authenticate: Bearer error="insufficient_scope", ...`                    |
| Host or Origin not allow-listed              | 403    | none                                                                          |

## Protected resource metadata (RFC 9728)

In `jwt` mode `GET /.well-known/oauth-protected-resource/mcp` is public and returns:

```json
{
  "resource": "<PUBLIC_URL>",
  "authorization_servers": ["<JWT_ISSUER>"],
  "scopes_supported": ["mcp", "notes:write"],
  "bearer_methods_supported": ["header"],
  "resource_name": "typescript-mcp-server"
}
```

The 401 challenge points at it through `resource_metadata`, so a client can discover the
authorization server. `scopes_supported` is the required scopes plus `notes:write`. The
route sits behind the Host check and answers only `GET` (`405` otherwise).

## Per-tool scopes

`create_note` and `delete_note` declare `scopeChallenge: requireScopes("notes:write")`.
For an authenticated caller without it the response is `403 insufficient_scope` naming the
missing scope. Read tools need only the base scopes. Without an authenticated caller
(stdio, `AUTH_MODE=none`) no scope is checked.

Tool annotations such as `destructiveHint` are advice to clients. They are not a security
control; the scope check is.

## Host and Origin (DNS rebinding)

A browser on a victim's machine can be tricked into sending requests to a server bound to
`127.0.0.1`. The server therefore checks the `Host` header against `ALLOWED_HOSTS` and any
`Origin` header against `ALLOWED_ORIGINS` (which defaults to `ALLOWED_HOSTS`) before it
authenticates. The literal origin `null` is refused. `/health` is exempt so platform probes
using an IP address work.

## What you must still do

- Choose an authorization server and put its issuer and JWKS URL in the configuration.
  This template does not ship one.
- Make the server's `PUBLIC_URL` the audience (resource indicator) your issuer puts in
  tokens for this server.
- Add the public host name to `ALLOWED_HOSTS`.
- Terminate TLS in front of the server; it speaks plain HTTP.
