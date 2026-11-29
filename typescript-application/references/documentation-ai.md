# Documentation for Humans and AI Agents

Every application needs docs a new engineer can follow and instructions a coding agent can act on without rediscovering the project. `AGENTS.md` is the canonical agent file; everything else points to it or to real documents.

An agent reads these files on every task, so each line costs context and a wrong line costs correctness. Keep them short, actionable and true.

## Which files, for whom

Create only files that serve a tool or workflow the project actually uses.

| File | Audience | Purpose |
| --- | --- | --- |
| `README.md` | Humans | Purpose, stack, prerequisites, install, configure, run, test, build, deploy, troubleshoot |
| `CONTRIBUTING.md` | Humans | Setup, branch and commit conventions, quality gates, PR requirements |
| `docs/architecture.md` | Both | Modules, boundaries, data flow, request lifecycle, integrations |
| `docs/development.md` | Both | Real commands: env setup, database, migrations, tests, coverage, Docker, debugging |
| `docs/testing.md`, `docs/deployment.md` | Both | Test conventions; deployment procedure and rollback |
| `docs/adr/NNNN-title.md` | Both | One decision each: context, options, decision, consequences |
| `AGENTS.md` | Agents (tool-agnostic) | Canonical instructions |
| `CLAUDE.md` | Claude Code | `@AGENTS.md` import plus Claude-specific additions |
| `GEMINI.md`, `.github/copilot-instructions.md` | Gemini, GitHub Copilot | Pointer to `AGENTS.md` plus tool-specific notes, only if those tools are used |

Deployment guides for a specific platform live beside the generic one (`docs/deployment/<platform>.md`; see `deploy-wasmer.md`, `deploy-cloudflare-workers.md`).

## Human documents

**README.md** answers, in order: what is this, what is it built with, what do I need installed, how do I configure it (`.env.example`), how do I run, test and build it, how is it deployed, what breaks and how do I fix it. Every command in it must exist.

**ADRs** record significant, hard-to-reverse choices (framework, ORM, queue, auth approach, runtime target). Keep them short:

```markdown
# 0004. Use Drizzle for persistence
Status: accepted · Date: 2026-11-29
## Context — what forced a decision
## Options — each with its real trade-off
## Decision — the choice and the deciding reason
## Consequences — what becomes easier, harder, or must be revisited
## References — links to docs, benchmarks, issues
```

Supersede an ADR with a new one rather than rewriting history.

## AGENTS.md

It must cover, with real commands rather than adjectives: project purpose; stack and versions; repository map; architectural rules and module boundaries; TypeScript standards in force; dependency policy; the exact validation commands; testing expectations; security constraints; git conventions; documentation duties; constraints that must not be broken.

"Write clean code" is not an instruction. "Services never import `fastify`; routes never touch the database directly; every new route has an integration test under `tests/integration`" is.

```markdown
# AGENTS.md — <project>
## What this is
<two lines>. Node <LTS>, Fastify, Zod, Drizzle/PostgreSQL, Vitest. ESM only.
## Map
`src/modules/<name>/{routes,handlers,service,repository,schemas}.ts` · `src/infrastructure/` · `tests/{unit,integration}/`
## Commands (all must exit 0 before you say "done")
pnpm install --frozen-lockfile · pnpm format:check · pnpm lint · pnpm typecheck
pnpm test:coverage (needs PostgreSQL; enforces 81%) · pnpm build
## Rules
- Validate every external input with Zod at the boundary; no `any`; no non-null `!` without a comment.
- Never edit an applied migration; add a new one. Never edit generated files.
- Do not add dependencies without a stated reason; run `pnpm why` first.
## Security
Tenant id comes from the session, never the request body. Never log tokens or bodies.
## Before finishing
Update `docs/` and this file if a command, boundary or convention changed.
```

Rules for writing it:

- Prefer pointers to detail (`see docs/architecture.md`) over pasting it; the file should fit in a screen or two.
- Every command is copied from `package.json` scripts and was run. An invented command teaches the agent to fabricate.
- State what to do when blocked: ask, or record the assumption; do not weaken a gate to proceed.

## CLAUDE.md, GEMINI.md, Copilot

Claude Code's official memory documentation (code.claude.com/docs/en/memory, last modified 2026-11-25, read 2026-11-29) specifies:

- By default Claude reads `AGENTS.md` **only when there is no `CLAUDE.md`** in the working directory or above. Once a `CLAUDE.md` exists, `AGENTS.md` is not read unless the file imports it or the *Project instructions* setting is `claude-md-and-agents-md`.
- `CLAUDE.md` can import files with `@path` syntax (relative paths resolve from the importing file, recursion up to four hops).
- The documented way to share one file across tools is a `CLAUDE.md` containing `@AGENTS.md`, with Claude-specific instructions written below the import.

```markdown
@AGENTS.md

## Claude Code
- Prefer `pnpm exec vitest run <file>` while iterating; run the full gate before finishing.
- Files not to touch casually: `src/db/migrations/**`, `pnpm-lock.yaml`.
```

Do not paste `AGENTS.md` into `CLAUDE.md`; duplication drifts into contradiction. For `GEMINI.md` and `.github/copilot-instructions.md`, write a short pointer ("Follow `AGENTS.md`") plus tool-specific notes. Whether those tools read `AGENTS.md` natively, and under which setting, changed during 2025-2026 and was confirmed only from secondary sources on 2026-11-29 (not from the vendors' own documentation), so check each vendor's current docs before relying on it; the pointer file works either way.

## Nested instructions

In a monorepo, keep repository rules in the root `AGENTS.md` and add a short `AGENTS.md` in an app or package that states only what differs: its runtime constraint, public interface, local test command.

Claude Code reads a subdirectory's `AGENTS.md` on demand only when that subdirectory has none of its own `CLAUDE.md` files (same documentation). If you add a `CLAUDE.md` there, it takes over, so give it its own `@AGENTS.md`. Never repeat parent instructions in the child.

## The architecture document an agent needs

`docs/architecture.md` must let an agent answer without grepping the whole tree:

1. Where does a new feature go?
2. Which existing modules may it call?
3. Which interfaces must stay stable?
4. Which tests must it add?
5. Which commands validate it?
6. Which security rules apply?

Include: entry points; each module's responsibility and public interface; allowed dependency directions (a Mermaid diagram helps); the request lifecycle from route to repository; data flow and transaction boundaries; authentication and authorisation; background processing; external integrations; shared utilities worth reusing.

```mermaid
flowchart LR
  route --> handler --> service --> repository --> db[(PostgreSQL)]
  service --> events
```

## Development workflow docs stay true

Document the real loop: setup, install, run, database init, migrations, run one test file, coverage, production build, Docker, debugging. Verify mechanically instead of by eye:

```ts
// scripts/check-docs.ts — run with tsx; fails if a doc names a script that does not exist
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts?: Record<string, string> };
const scripts = new Set(Object.keys(pkg.scripts ?? {}));
const builtins = new Set(["install", "add", "remove", "update", "exec", "dlx", "why", "outdated", "audit", "pack", "deploy", "approve-builds", "run"]);
let bad = 0;
for (const file of ["README.md", "CONTRIBUTING.md", "AGENTS.md", "docs/development.md"]) {
  for (const [, name] of readFileSync(file, "utf8").matchAll(/pnpm (?:run )?([a-z][a-z0-9:-]*)/g)) {
    if (name && !scripts.has(name) && !builtins.has(name)) {
      console.error(`${file}: unknown script "pnpm ${name}"`);
      bad += 1;
    }
  }
}
process.exit(bad === 0 ? 0 : 1);
```

Run it in CI. This repository's own skill validator does the same for its templates.

## Rules for AI agents working in the project

| Rule | Reason |
| --- | --- |
| Read existing code and reuse its patterns before inventing an abstraction | Consistency beats cleverness |
| No new dependency without a reason, a `pnpm why`/registry check, and a note | Supply-chain and maintenance cost |
| Do not change a public API silently | Consumers break |
| Do not weaken `tsconfig` strictness, lint rules or coverage to get green | Gates exist to catch this |
| Do not bypass or delete tests; a failing test is information | |
| Never suppress a lint or type error without a one-line reason | Suppression hides defects |
| Do not invent configuration variables; add to the validated env schema and `.env.example` | Undeclared config fails at runtime |
| Do not hand-edit generated files (OpenAPI output, Wrangler types, migration snapshots); change the source and regenerate | Next generation overwrites it |
| Never modify an applied migration; add a new one | Environments already ran it |
| Never print, log or commit secrets | |
| Update the docs when architecture, commands or conventions change | Docs are part of the change |

## Project-local skills

Create a skill only for a workflow that repeats and has a checkable procedure (add an endpoint, add a migration, prepare a release). Put it at `.claude/skills/<name>/SKILL.md` with a `name` and a `description` that says when to use it, then purpose, required context, numbered steps with real commands, quality gates, expected deliverables, and what to do on failure. Keep the steps provider-neutral so another agent can follow them. One-off tasks are not skills.

## Keeping docs in sync

| Change | Update |
| --- | --- |
| Module boundary or dependency direction | `docs/architecture.md`, `AGENTS.md` map |
| Route, schema or auth contract | OpenAPI source, `docs/architecture.md` if flows change |
| Script or tool | `package.json`, `README.md`, `docs/development.md`, `AGENTS.md` |
| Infrastructure or hosting | `docs/deployment.md`, platform guide, CI |
| Convention | `AGENTS.md`, then any pointer file |
| Significant decision | A new ADR |

Remove obsolete instructions in the same commit. Contradictions between `AGENTS.md`, `CLAUDE.md` and a README are defects: the agent picks one arbitrarily.

## Alternatives and trade-offs

| Approach | Strengths | Costs | Choose it when |
| --- | --- | --- | --- |
| `AGENTS.md` canonical + thin pointers | One source of truth | Each tool's loading rules must be checked | Default |
| One file per tool, each complete | Works with zero tool knowledge | Drift and contradiction | Never, beyond a short bridge period |
| `CLAUDE.md` as a symlink to `AGENTS.md` | No duplicate text | Symlinks misbehave on some platforms and archives; no room for Claude-only notes | Single-platform teams that accept that |
| Docs only in the wiki | Easy to edit | Out of sync with code, invisible to agents in the repo | Avoid for anything an agent must follow |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Claude ignores `AGENTS.md` | A `CLAUDE.md` exists without `@AGENTS.md` | Add the import (or set *Project instructions* to `claude-md-and-agents-md`) |
| Nested `AGENTS.md` not applied | The subdirectory has its own `CLAUDE.md` | Give that file `@AGENTS.md` |
| Agent runs a command that does not exist | Docs name a script the project lacks | Run `scripts/check-docs.ts` in CI; fix the docs |
| Agent follows an outdated rule | Instructions changed in one file only | Search all instruction files; keep one source |
| Agent skips gates | Instructions are vague or contradictory | State exact commands and "all must exit 0" |
| Instruction file is huge | Everything pasted in | Move detail to `docs/`, leave pointers |

## Related references

- `architecture.md` — the structure the architecture document describes.
- `tooling-dependencies.md` — the scripts and commands the docs must match.
- `testing.md` — what to state in the testing doc.
- `build-release-ci.md` — CI checks that keep docs honest, and `docs/deployment.md` content.
- `monorepo.md` — nested instructions per package.
- `mcp-servers.md` — the `docs/mcp/` set for MCP servers.
