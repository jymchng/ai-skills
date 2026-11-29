# AGENTS.md — working on the `typescript-application` skill

Entry point for any agent asked to change this skill. It is scoped to the skill's own
source; the repository-wide rules live in the root `AGENTS.md`. `CLAUDE.md` adds nothing
project-specific — if the two disagree, this file is correct.

## What this directory is

An Agent Skill. `SKILL.md` is the agent-facing manual, `references/` is depth loaded per
stage, `templates/` holds three runnable projects that get copied into other people's
repositories, and `tests/` proves the skill's claims match what ships.

| Path | Role |
|---|---|
| `SKILL.md` | Workflow, operating rules, reference index. Keep the `description` under 1024 characters and keep `name: typescript-application`. |
| `references/*.md` | One topic per file, each linked from `SKILL.md`. |
| `templates/typescript-application/` | Node backend: Fastify, Zod, Drizzle, PostgreSQL, pino, Vitest, tsup. |
| `templates/typescript-mcp-server/` | MCP server over stdio and Streamable HTTP. |
| `templates/typescript-worker/` | Hono worker for Cloudflare Workers (and Wasmer Edge where documented). |
| `tests/test_skill_assets.py` | Structural validator; standard library only. |

Nothing at the skill root is installed or built. Each template is its own pnpm project.

## Commands

```bash
python3 -m unittest discover -s tests -v          # the skill's structural checks
```

After touching a template, validate it from a **copy** so the checked-in directory never
collects `node_modules`, `dist` or `coverage`:

```bash
cp -R templates/<name> "$TMPDIR/<name>-check" && cd "$TMPDIR/<name>-check"
CI=true pnpm install --frozen-lockfile
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test:coverage && pnpm build
```

Run each gate and read its own exit code. Do not pipe a gate through `tail` or `head`: the
pipeline reports the last command's status, so a failing gate looks green. Backend and MCP
templates additionally need a disposable PostgreSQL or the Docker build to be exercised;
use uniquely named containers and remove them afterwards.

## Invariants — break one and you have broken the skill

1. **Templates must run.** A file in `templates/` is copied out and executed elsewhere.
   A change that renders but does not install, type-check, test or build is a regression
   whatever the structural validator says.
2. **The coverage floor is 81% on all four metrics** in every template's
   `vitest.config.ts`, and the validator checks it. Do not lower it, and do not raise the
   number by excluding real logic.
3. **Strict TypeScript flags stay on** in every template (`strict`,
   `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
   `noFallthroughCasesInSwitch`).
4. **MCP stdio servers never write to stdout except protocol messages.** Logs go to stderr;
   the template has a test and a lint rule for it.
5. **No leakage.** Nothing shipped may contain machine paths, account names, e-mail
   addresses or secrets. The validator holds its blocklist split into fragments so this
   repository does not contain the strings it forbids; do not "simplify" it.
6. **Documented commands exist.** Every `pnpm <script>` in a README or `AGENTS.md` is a
   real script in that template's `package.json`; the validator enforces it.
7. **Third-party GitHub Actions are pinned to full commit SHAs** with the tag in a
   comment, with least-privilege `permissions`, `timeout-minutes` and `concurrency`.
8. **References describe verified reality.** Version numbers, CLI flags and config
   schemas for Wasmer, Cloudflare and MCP come from current official documentation and are
   dated; unverified behaviour is labelled as such. Never invent manifest fields.
9. **No deployment from this repository's own tooling.** Never run `wasmer deploy|publish`,
   `wrangler deploy` (without `--dry-run`), `npm publish` or any command that creates
   remote state while validating a template.

## How to change something

| You want to change | Edit | Then |
|---|---|---|
| Workflow or operating rules | `SKILL.md` | keep every reference linked; re-run the validator |
| A reference | `references/<topic>.md` | check commands and versions against sources; keep `SKILL.md`'s index row accurate |
| A template dependency or config | that template's `package.json` / config | regenerate `pnpm-lock.yaml`; re-validate from a clean copy |
| A new template category | `templates/<name>/` | add it to `SKILL.md`, `README.md` and the validator's template table |

## Style

English, present tense, no marketing. Comments say *why*, never *what*. State caveats
where they apply, not in a document nobody reads at the moment of the mistake.
