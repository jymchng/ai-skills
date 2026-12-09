# ChatGPT OAuth

An agent skill for diagnosing Codex login and integrating registered Sign in with ChatGPT. It covers device codes, loopback and HTTPS callbacks, PKCE, account consent, token renewal, inference routing and verification with fixtures or user-approved sessions.

Install with:

```sh
npx skills add jymchng/ai-skills --skill chatgpt-oauth
```

Ask your agent to use the skill for requests such as “Fix Codex login on an SSH host” or “Review our Sign in with ChatGPT callback and plan consent.” The skill contains instructions and references. It does not install an OAuth client or handle credentials.

Start with [SKILL.md](SKILL.md). Run the package checks from the repository root with:

```sh
python3 -m unittest discover -s chatgpt-oauth/tests -v
```
