@AGENTS.md

# CLAUDE.md

Claude Code specifics. Everything normative is in `AGENTS.md` (imported above).

- Read `docs/deployment/cloudflare-workers.md` before touching `wrangler.jsonc`, bindings or the
  deploy job in `.github/workflows/ci.yml`; read `docs/deployment/wasmer.md` before touching
  `deploy/wasmer/`.
- `wrangler` and `wasmer` can be logged in on this machine. Only run read-only or local commands
  (`pnpm build`, `pnpm types`, `pnpm dev`, `pnpm wasmer:check`) unless the user asks you to deploy.
- `worker-configuration.d.ts` is large and generated. Do not open or search it; read
  `wrangler.jsonc` to learn what `Env` contains.
- Run `pnpm test:unit` while iterating and the full gate list from `AGENTS.md` before reporting
  done. Say which gates you ran and which you did not.
