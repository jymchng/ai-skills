# CLAUDE.md (same rules as AGENTS.md)

Rules for changing this skill (not for using it — that is `SKILL.md`).

1. `template/` must stay buildable as scaffolded: after any change, scaffold into a temp directory,
   run `bun install`, `bunx tsc --noEmit`, `bun run build`, serve it and run
   `bun run check:mobile`. A template change that was not built is a guess.
2. Any new non-negotiable behaviour (version tag, copy control, mobile) needs a rule in
   `scripts/validate_website.py` **and** a test in `tests/test_website_skill.py` that breaks it and
   expects the rule to fail.
3. No other project's name may appear in `template/` (the validator blocks it). Tokens are
   `{{snake_case}}`; do not write `{{` for any other reason in template files.
4. Deployment claims must say what was actually run. Mark untested paths as untested.
5. The chat overlay (`template-chat/`) is optional and must stay pinned to `openrouter/free`,
   server-keyed (`OPENROUTER_FREE_API_KEY`) and hidden when disabled; its `chat-*` validator rules are
   part of the contract. Overlay changes are built and gated like template changes.
6. Footer pages, OG metadata, the logo and DEPLOYMENT.md/CHANGELOG.md are part of the contract:
   `validate_website.py` rules + `tests/test_legal_seo.py`, and `check-seo.mjs` for the rendered site.
   OG images must keep a real `.png` path (static hosts need `image/png`); legal text must never claim
   compliance.
7. Verify layout fixes against a production build, not `next dev` (stale CSS).

```bash
python3 scripts/validate_website.py --template --verbose
python3 -m pytest tests -q
```
