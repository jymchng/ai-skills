# Verification and field notes

## Prove the stage that matters

| Stage | Suitable evidence |
| --- | --- |
| Entry point | A fresh browser reaches the actual Settings, sidebar or CLI path and its primary sign-in action starts the chosen flow. |
| Device challenge | The UI displays the issuer verification URL and a nonempty fresh code. Polling, expiry, cancel, retry and reload behave as designed. For a device-code-only UI, confirm the initial action opens no window and no alternative OAuth control is present. |
| Browser authorize | The browser reaches OpenAI through the exact configured redirect and registration. A redirect to a sign-in or consent page proves the authorization request reached that stage. |
| Approval and token exchange | A user approves in their own browser. The configured callback or poll succeeds, the exchange finishes, and the expected account becomes signed in. Record outcomes without printing artifacts. |
| Session persistence | The same account is visible after reload or process restart. Refresh, sign-out and switching accounts behave independently of any app login. |
| Inference | With permission to use that account, fetch its model catalogue and complete a minimal response using an entitled model. A success requires an actual completion event and usable output. |

Start with mocked exchange and poll responses. Test pending then approved, missing or malformed fields, provider denial, expiry, transient failure, and late completion after cancellation. Include concurrent refresh and replay cases where the implementation owns those transitions. For browser callbacks, test success with an exact state, PKCE verifier and route, then expired state, mismatch, duplicate callback, missing verifier, denial, and a token endpoint timeout. Seed a synthetic session to test signed-in surfaces including logged-in account identity and sign-out isolation. Assert that neither raw nor redacted tokens appear in ordinary UI.

For interactive verification, let the account holder operate the same trusted app or Codex session that initiated the attempt. Keep the test browser profile or native credential store isolated and under that person's control. Keep credentials and device codes out of screenshots, traces, HARs, shell history, chat, crash dumps and CI artifacts. A real user code displayed by the app is evidence of challenge creation only. If approval is outside the task or unavailable, explicitly record which later steps were verified with fixtures.

## Triage by the first failure

| Symptom | Check |
| --- | --- |
| Device option unavailable or refused | Confirm the requested product and account/workspace setting, issuer, client registration, installed version and route. An identity registration does not automatically add the Codex device protocol. |
| Verification page loads but waiting never ends | Check the selected workspace, challenge expiry, issuer match, poll status and pacing, and whether another instance has consumed the attempt. |
| Code exchange fails after approval | Check whether the implementation used the device exchange URI and server-generated verifier. For a browser callback check the original verifier, exact redirect string and the client that started the transaction. |
| Browser says localhost refused the connection | Check the bound address and port and which machine runs the browser. Confirm listener readiness before navigation and verify any SSH forwarding. |
| Authorization returns a generic 400 | Compare the exact client configuration against a known-good request, with sparse probes. A 400 alone cannot establish that a redirect URI is invalid. Throttling and a malformed request can look the same. |
| API call answers HTML or cannot reach upstream | Compare the app's deployed route status, content type and safe body classification with relevant upstream behavior. A static host can serve its SPA fallback on a missing proxy route. An unexpected HTML page can also be a gateway challenge. |
| Got a session but inference failed | Check bearer type, issuer/audience or resource, granted scopes, selected workspace, model slug, current entitlement, and the response parser. Keep those conclusions separate. |

For a diagnostic record use method and path, status, content type, elapsed time, allow-listed error code, request ID, and body classification. Strip query strings on callback URLs and avoid logging request or response bodies on auth routes. Test proxies with mocked upstreams or deliberately invalid placeholders when that proves routing. Avoid repeatedly probing real authorize or issuance endpoints.

## Larpable field notes, December 2026

These findings describe the deployed browser app and the integration it used at that time. They help diagnose forks and related apps. Use current OpenAI documentation and the installed client as the authority for new work.

- Larpable initially experimented with several OAuth endpoints, popup plus paste-back, and a loopback helper. A deployed site could start the old browser leg, but the callback pointed at the visitor's loopback interface. The old paste-back UI also disabled its own Finish control while waiting for the user. Larpable removed these options from its product. Its final interface uses the same device-code control from Settings, the sidebar, and the dashboard.
- The Sign in button once used a configurable endpoint that lacked device support. On a working Codex endpoint, requesting a real code succeeded and the verification link was exactly `https://auth.openai.com/codex/device`. A stale endpoint preference could also reintroduce the bug, so new login ignored it. Existing sessions retained their issuing endpoint for renewal.
- A resumed code was initially restored using the verification URL from a different endpoint and displayed an empty link. The fix restored the original configuration for that attempt. Test the restored URL as well as the code.
- Chromium on the deployment verified real challenge display, URL, cancellation and retry, and absence of a popup from both Settings and the shared dialog. The run did not visit the verification page or complete a fresh account approval. It did not establish verification-page redirects or account settings. The current CLI prerequisites are documented separately in [Codex login](codex-login.md).
- Old experiments with `dynamic_agent_client` returned `invalid_client` for direct Codex device issuance. That observation does not describe the current Sign in with ChatGPT product, which uses its documented issued registration. The app's former localhost and CORS observations were specific to its client, request and origins.
- One earlier authenticated inference measurement succeeded through the proxy despite a mislabeled stream. Another request failed for a model the selected plan did not have. Those were two different problems and produced misleadingly similar UI errors before the app started reporting status and response details.
