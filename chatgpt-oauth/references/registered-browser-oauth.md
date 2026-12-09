# Registered Sign in with ChatGPT

Use this path when integrating ChatGPT identity into an app. Register a client for the right integration type and register each callback URL with OpenAI. The current website guide describes a limited trial for selected commercial partners. Confirm access for the app's organization before committing to this route. Obtain the app's issued client ID and configured token-endpoint authentication method. Refer to the current guide for the app type and keep registration separate from Codex's own client configuration.

[Sign in with ChatGPT](https://developers.openai.com/siwc) · [Request a client ID](https://developers.openai.com/siwc/request-client-id)

## Start a browser transaction

1. Load discovery metadata from the configured, trusted issuer. For OpenAI production this is `https://auth.openai.com/.well-known/openid-configuration`. Check the issuer and use the issuer's advertised authorization endpoint, token endpoint and JWKS URI. OpenAI's current website guide shows `/api/accounts/authorize` and `/api/accounts/oauth/token`. Keep callback destinations and issuer configuration under application control.
2. On sign-in, create an expiring pending record bound to the initiating browser session. Generate independent random `state` and `nonce`, and an S256 PKCE verifier. The challenge is base64url without padding of SHA-256 over the verifier. Save the issuer, issued client ID, exact redirect URI, verifier, nonce, purpose and a validated return path. Use shared storage with atomic consumption if multiple processes can serve callbacks. Preserve distinct concurrently started attempts or explicitly invalidate the old one.
3. Build the authorize URL with `response_type=code`, issued client ID, exact registered redirect URI, requested scopes, state, nonce, challenge and `code_challenge_method=S256`. For identity use the documented identity scopes. Include any metadata required by the app's current registration type. Navigate the user to OpenAI to sign in and review consent.
4. Send users back only to a validated local application route after sign-in. Handle a blocked popup or abandoned flow with clear retry behavior if the product uses a popup. A top-level redirect works without depending on the opener relationship.

A public client cannot keep a client secret. If the registration requires a secret or another confidential-client authentication method, do the exchange on the backend according to its assigned method.

## Finish, verify, and link

- Validate the callback route and the transaction's state and initiating browser binding before acting on success or an authorization error. Check any issuer or client identifier supplied by the provider as specified for that app type. Reject missing, duplicate or inconsistent parameters, expired attempts, stale attempts and replays. Atomically claim the record before the exchange so a second callback cannot redeem the same code.
- Exchange the code using the original verifier, exact redirect URI and issued client configuration. Parse endpoint errors without retaining raw messages or bodies containing credentials. Clean callback parameters from the browser destination and prevent the callback page from sending them to third parties through referrers or telemetry.
- Validate the ID token with an OIDC library. Check the signature against the issuer's trusted JWKS, issuer, audience and authorized party when applicable, nonce, and time claims. Decode-only JWT parsing is useful for diagnosing display fields and insufficient to authenticate an identity.
- For the website integration, key the account mapping by verified issuer, issued client ID, and subject. Email and plan are display metadata. Linking to an existing account requires confirmation or the app's established account-linking policy. Confirm the verified account matches the selected account before replacing credentials on reauthorization.
- Issue the application's own session cookie and rotate the session on authentication. For the documented top-level website flow use `HttpOnly`, `Secure`, and `SameSite=Lax`, and clear the short-lived transaction cookie after completion. Store provider tokens only if the product needs them, with expiry and granted scopes tied to the verified account. The application session and permission to use a ChatGPT plan have separate lifecycles.

[OpenAI website integration guide](https://developers.openai.com/siwc/website)

## Optional ChatGPT plan usage

The documented direct plan-usage flow is for eligible open-source and locally hosted apps. For a paid or remotely hosted app, use the interest form linked from OpenAI's plan-usage overview and follow the registration path approved for that app. A website identity client and extra scopes alone do not enable hosted plan usage.

For the documented direct flow:

1. Persist an opaque `ext_agent_host_id` for the runtime. In initial authorization send `client_id=dynamic_agent_client`, that host ID, and `agent_name_hint` set to the actual app name. Use the required HTTP loopback URI on `127.0.0.1` from the start. Only the port may vary across attempts. Within an attempt the authorize and exchange URI must match exactly.
2. Request `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct` with `resource=https://api.openai.com/v1`. Generate and validate the same state, nonce and S256 PKCE values as for any browser transaction.
3. For initial registration, take the issued client ID from the state-validated callback and use it in the form exchange with the original verifier, callback URI and resource. Fail an incomplete registration without an issued ID. Persist the issued ID and verified account together. On reauthorization send the saved issued client ID and the same host's ID. Reject a returned client ID that conflicts with the pending attempt. Keep account hints associated with the selected account.
4. Use the token response's granted scopes to decide whether plan usage is enabled. A verified identity with no plan grant can still be signed in. If the callback instead returns `access_denied`, validate state and end the attempt without exchanging a code or establishing a new identity. An independently established app session can stay active. Offer another authorization from an explicit user action when appropriate.

Read [Sessions and inference](sessions-and-inference.md) for the corresponding endpoint and test.

[Plan usage overview](https://developers.openai.com/siwc/token-sharing-open-source) · [Registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) · [Errors and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)
