# google-oauth

An agent skill for adding Google sign-in to a web application — correctly, and with a diagnosis
path when it is already broken. It ships a small dependency-free account service and the browser
rules that decide what a person sees.

## Use

```
/google-oauth                    add Google sign-in to this app
/google-oauth review             audit an existing Google flow
/google-oauth diagnose redirect_uri_mismatch
/google-oauth service            build only the account service
```

Install by placing this directory where your agent loads skills (for Claude Code,
`~/.claude/skills/google-oauth/` or a project's `.claude/skills/google-oauth/`).

## What it does

The authorization-code flow, implemented the way the failure modes demand:

- `state` is a single-use database row, consumed inside the reading statement.
- The code is exchanged server-to-server; the `id_token`'s `iss` and `aud` are checked, and
  identity comes from the userinfo endpoint over TLS.
- Only `email_verified === true` signs anyone in; identity is the provider subject, never the
  email.
- The callback hands the browser a 60-second single-use code, and the app swaps it for a token
  over a POST — so no token ever appears in a URL.
- Session tokens are stored only as `sha256(token)` and sent as `Authorization: Bearer`.
- CORS is an origin allowlist that also gates redirect targets; provider errors never reach the
  browser.
- Every refusal maps to a sentence a person can act on, and "could not reach the service" is not
  "signed out".

## Contents

| Path | Purpose |
| - | - |
| `SKILL.md` | Agent-facing workflow, rules, diagnosis table |
| `references/` | Google Cloud setup, configuration, server flow, client flow, security, testing, failure modes, integration, other providers |
| `templates/server/` | Dependency-free Node service; 20 tests over real HTTP with only Google faked |
| `templates/client/session.ts` | Framework-agnostic browser rules; 15 tests |
| `scripts/validate_skill.py` | Validates this skill's own structure |
| `tests/` | Proof the skill's structure and metadata are intact |

## Run the templates

```bash
cd templates/server && node --test test/*.test.mjs     # 20 tests
cd templates/client && bun test                        # 15 tests
```

The server runs with no dependencies: `cp .env.example .env`, fill in the Google pair and the
origins, then `npm start`.

## Limitations

- It cannot create a Google Cloud client for you; [references/google-cloud.md](references/google-cloud.md)
  is the checklist for the console work, and the callback URI must be registered exactly.
- The server template stores state in memory so it runs and tests anywhere. A real deployment
  needs the SQL in [references/server-flow.md](references/server-flow.md) — the conditional
  updates are what make `state` and the one-time code single-use under concurrency.
- It covers Google and describes how to add another provider; it does not implement GitHub,
  Microsoft, Apple or a password flow.
- A real end-to-end check needs a browser and a Google account; the tests prove the flow with
  Google faked, which is necessary and not sufficient.

## Validate

```bash
python3 google-oauth/scripts/validate_skill.py
python3 -m pytest google-oauth/tests -q
```
