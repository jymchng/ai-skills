---
name: chatgpt-oauth
description: Help implement or troubleshoot ChatGPT account sign-in for Codex CLI, Codex App Server, or a registered Sign in with ChatGPT app. Use for device-code login, browser OAuth with PKCE and loopback or HTTPS callbacks, account session renewal, or diagnosing model access after ChatGPT sign-in.
---

# ChatGPT OAuth

Identify the client, issuer, environment, and goal before choosing endpoints. Find the existing login entry point, where state and credentials live, and the first failing step.

| Goal | Use |
| --- | --- |
| Sign in to Codex on a workstation | Browser login with `codex login` or Codex App Server. |
| Sign in to Codex on a remote or headless machine | Device code with `codex login --device-auth` or Codex App Server, subject to ChatGPT account or workspace settings. |
| Add ChatGPT identity to a website | Register the app and use OpenAI's Sign in with ChatGPT authorization-code flow with the app's registered callback. |
| Let eligible users run inference with their plan in a third-party app | Use the registered Sign in with ChatGPT plan-usage path when eligible. Treat identity and inference consent as separate outcomes. |
| Run a service, unattended job, or standard API integration | Use the API's documented project authentication. A browser account session is tied to a user and workspace. |

- Read [Codex login](references/codex-login.md) for CLI/App Server commands, device-code polling and exchange, browser loopback PKCE, and historical direct endpoint observations.
- Read [Registered browser OAuth](references/registered-browser-oauth.md) for website sign-in, callback validation, identity linking, and optional plan-usage consent.
- Read [Sessions and inference](references/sessions-and-inference.md) for credential storage, refresh rotation, account-specific model discovery, and response streaming.
- Read [Verification](references/verification.md) for mock coverage, live browser acceptance, proxy diagnosis, and the Larpable field notes.

Keep the login method the user requested. If device code is the only supported sign-in in the target UI, route the primary button to that flow and remove competing authorization methods there. Maintain the issuer and client association on existing sessions so they can still refresh.

Keep live approval in the account holder's browser. Use synthetic values in tests and keep device codes, callback URLs, authorization codes, verifiers, and tokens out of logs, screenshots, and chat. Report verification in stages: challenge or redirect, approval and exchange, persisted session, model access, and a completed inference response. Each stage needs its own evidence.
