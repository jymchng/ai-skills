# Session lifecycle and inference

## Credential ownership and renewal

- Keep the application's identity session separate from the provider account used for inference. Signing out of one should clear only the intended session. Decide separately whether product sign-out clears local state, revokes provider grants, or both. Route revocation to the issuer's documented endpoint if supported and requested.
- Prefer the native keyring or managed credential store for installed clients. For hosted apps, prefer backend credential storage scoped to the verified account and a secure application session cookie. Browser-readable storage is accessible to scripts on that origin. Treat XSS and same-origin integrations as part of the credential threat model in an existing browser-only design. Avoid putting tokens in URLs, UI, logs or diagnostic bundles, even as token fragments.
- Persist an issuer- and client-bound session with verified identity, granted scopes, expiry, and any required workspace binding. Treat a plan label as display data. Authorize requests based on the provider's actual response and the app's own controls.
- Refresh early with bounded clock skew if necessary. Serialize refresh for each credential across concurrent requests. Persist rotated tokens as a single update and keep an existing refresh token when the provider explicitly supports omission on renewal. Use versioned writes so an old refresh cannot overwrite sign-out, account switching or a newer refresh.
- Distinguish invalid or revoked credentials from a timeout, network issue, rate limit or transient provider error. Move to reauthentication when the issuer confirms a terminal condition for the current credential. Keep the session on transient failures and use bounded backoff. Parse provider errors as documented, with support for string and nested error forms where the deployed provider emits both.
- Retry a request after renewal at most once when its semantics permit. A disconnected stream or timeout does not establish that the upstream request was never processed.

[Codex credential storage](https://learn.chatgpt.com/docs/auth) · [Sign in with ChatGPT accounts and sessions](https://developers.openai.com/siwc/token-sharing-open-source/accounts-and-sessions)

## Route inference by credential

| Credential | Transport |
| --- | --- |
| Standard OpenAI project API key | Public OpenAI API under the API project. |
| Registered Sign in with ChatGPT token with granted plan-usage scope | The documented public API plan-usage path. List available models with the same account bearer at `https://api.openai.com/v1/models` and send eligible inference to `POST https://api.openai.com/v1/responses`. The current guide uses `stream: true` and `store: false`. |
| Codex-managed ChatGPT account | Run inference through Codex CLI or App Server. Codex internally uses a ChatGPT backend transport. Its model list, credential and headers are implementation-specific. Existing direct integrations should identify the exact upstream route and token type before interpreting a failure. |

[Official plan usage models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) · [OpenAI's description of Codex transports](https://openai.com/index/unrolling-the-codex-agent-loop/)

Use the selected account's model catalog. A cached or bundled list can be useful for quick display but cannot establish entitlement. If discovery works and the response says `model_not_found` or `model_not_in_accessible_catalog`, confirm the requested model slug and account/workspace. An empty catalog and a failed authentication request are different outcomes. Keep authentication, model availability, and quota errors distinct in the UI.

## Streaming and a same-origin proxy

When a deployed browser origin cannot call an authorized upstream directly, compare the preflight and request on that origin with the deployed proxy response. A proxy must preserve the correct request semantics and stream the response without buffering. Limit methods, destinations and headers to the integration's needs. Prevent arbitrary targets and credential-bearing redirects. Strip cookies and unrelated headers and disable credential/body logging, caching and analytics. Preserve useful sanitized error codes, HTTP status, and request identifiers.

A historical browser Codex integration got a valid event stream with no upstream content type and with `text/plain` after proxying. Diagnose the response through status, declared media type and a safe classification of its first bytes. If this condition is observed, keep any peeked bytes and parse the whole stream. Avoid routing every non-`text/event-stream` body into a JSON decoder or treating an HTML error page as a successful stream.

Handle text deltas, tool calls and arguments, failures, incomplete responses, and the protocol's terminal event. A closed socket without a valid completion signal can be ambiguous or truncated, even after useful deltas. Preserve the meaningful terminal status and any reported output limit rather than sending incomplete tool arguments to an executor.
