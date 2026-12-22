# AGENTS.md — working in this repository

This file is the entry point for any agent — Claude Code, Codex, Cursor, Copilot, a
hand-rolled loop — asked to add, fix or review a skill here. `CLAUDE.md` adds only what a
Claude Code session does differently; if the two ever disagree, this file is correct.

## What this repository is
A collection of independent **Agent Skills**, each its own top-level directory with no
dependency on any other skill's internals:

| Skill | What it is | Status |
| --- | --- | --- |
| `python-project/` | Scaffolds and validates a Python project (uv, nox, ruff, pytest, coverage) | Merged |
| `webapp-project/` | Scaffolds a production-shaped Next.js SaaS (Drizzle, Better Auth, Stripe, Vitest/Playwright) | Merged |
| `vulnerabilities-scan/` | Runs a security audit across a target repository and files findings | Merged |
| `rust-web-backend/` | A Rust web-backend scaffold, in progress | Not yet merged into `main` — exists on its own branch/worktree |
| `wasmer/` | A bundle of six `wasmer-edge-*` skills for deploying full-stack apps to Wasmer Edge (deploy, databases, volumes/S3, secrets, jobs/observability, fullstack) | On `wasmer-skills`, pending merge |
| `book-prose/` | Guides natural, reader-facing book prose with first-person narration, direct address, inclusive voice, and connective flow | Proposed on `book-prose-skill` |
| `deploy-tako/` | Provisions a Tako workstation or CI identity, writes a correct `tako.toml`, deploys a container app, and **verifies the live route and certificate** rather than trusting the release ID | Proposed on `deploy-tako-skill` |
| `kanban-relentless/` | Runs a budgeted multi-agent delivery loop from a Kanban board for any software project: one card, one worktree, one merged PR with passing CI. KanbanOS is the board it documents | Merged |
| `working-agreement/` | Teaches an agent an owner's working rules for any repository: private instruction, progress and answer logs, commits and worktrees, delegation, tests, releases and honest reports. Two scripts set up the private files and check whether a worktree can be deleted | Merged |

Each skill is self-contained: it does not import, reference or depend on another skill's
code, template, or scripts. Shared conventions (described below) are duplicated per skill
on purpose — a rule enforced by one skill's own validator never silently applies to another.

## The shape a skill takes
Not every skill has every piece, but the vocabulary is consistent:

| Piece | Purpose |
| --- | --- |
| `SKILL.md` | The agent-facing manual. YAML frontmatter with `name` (must match the directory name) and `description` (states *when* to use the skill, under the platform's character limit). |
| `references/` | Depth loaded on demand — one topic per file, read only when the stage at hand needs it. Not a dump of everything the skill knows. |
| `template/` | A complete, runnable project a skill copies out and extends — not a gallery of snippets. Every file in it is expected to actually work once rendered into someone's repository. |
| `scripts/` and/or `tests/` | The machinery (a scaffolder, a validator) and proof that the machinery can fail. |
| `README.md` | The human-facing install/capabilities/limitations doc — distinct from `SKILL.md`, which is agent-facing. |
| `CLAUDE.md` / `AGENTS.md` (per skill) | Skill-specific agent instructions, layered on top of this root file — read both, this file does not make a skill's own copy redundant. |

`python-project/` is the most complete reference implementation of this shape — read its
`AGENTS.md` and `scripts/validate_template.py` before building a new skill from scratch.

## Validating a change
There is no single repo-wide command: each skill's toolchain differs (`python3` standard
library only for `python-project/` and `vulnerabilities-scan/`; `pnpm`/Node for
`webapp-project/`). Run the specific skill's own validator before claiming a change works:

```bash
# python-project
python3 python-project/scripts/validate_template.py
python3 -m pytest python-project/tests -q

# webapp-project — the skill's own structural checks (no Node toolchain needed for this part)
python3 -m unittest discover -s webapp-project/tests -v

# webapp-project — the bundled template's own gates, if template/ code changed
cd webapp-project/template && pnpm install && pnpm check && pnpm build

# vulnerabilities-scan
python3 -m pytest vulnerabilities-scan/tests -q

# wasmer (structural checks only — no Wasmer account needed)
python3 wasmer/tests/validate_skills.py wasmer
python3 -m unittest discover -s wasmer/tests -v

# deploy-tako (stdlib only — no Tako network needed for structural checks)
python3 deploy-tako/scripts/validate_skill.py
python3 -m unittest discover -s deploy-tako/tests

# kanban-relentless (stdlib only)
python3 kanban-relentless/tests/validate_skill.py

# working-agreement (stdlib and git only)
python3 -m unittest discover -s working-agreement/tests
```

A skill whose validator is green but whose rendered output doesn't actually run (a
scaffolded Python project that fails `nox`, a copied Next.js template that fails `pnpm
build`) is not done — the validator checks structure, not runtime correctness, and both
matter.

## Git workflow actually used here
Every merged skill (`python-project`, `webapp-project`) was built on its own branch via an
isolated git worktree, opened as a pull request, and merged into `main` with a plain merge
commit (`git merge --no-ff` / `gh pr merge --merge`) — never squashed, never rebased. See
PR #1 and PR #2 for the precedent. `vulnerabilities-scan` predates this convention and was
built directly on `main`; follow the worktree+PR pattern for anything new regardless.

Worktrees for this repository's own skill work live at `~/ai-skills-wt/<branch-name>` by
convention (not `.claude/worktrees/`, which is a different, session-managed location used
for ad hoc Claude Code worktree sessions). Branch naming has not been fully consistent
(`python-project-skill`, `webapp-project-skill`, `rust-web-backend` — with and without a
`-skill` suffix); match whichever a skill's own existing branch uses rather than inventing
a third convention.

**Never push directly to `main`.** Every change — including a root-level file like this
one — goes through a branch and a PR, reviewed before merge, even for a single maintainer.

## Invariants
1. **`SKILL.md`'s `name` frontmatter matches its directory name.** An agent discovers
   skills by directory; a mismatch is a silent discovery failure, not a cosmetic issue.
2. **A skill's `description` states *when* to use it, not only *what* it does.** The
   description is what a routing agent matches against a user's request — "builds a
   Next.js app" is weaker than "use when asked to build a web app, SaaS product..." with
   the actual trigger phrases spelled out.
3. **Ship what you claim.** If a skill's `README.md` or `SKILL.md` lists a file, that file
   exists and is not a placeholder — `python-project`'s `check_leakage` and
   `webapp-project`'s `test_every_required_file_exists_and_is_not_empty` both enforce this
   mechanically; a new skill should have the equivalent.
4. **A reference documents reality, or says plainly that it doesn't yet.** `webapp-project/references/subscriptions-and-tagging.md` and
   `webapp-project/references/invoicing.md` are explicit about describing architecture to
   build, not code already in `template/` — do not let a reference imply something is
   wired up when it is only designed.
5. **No skill's template leaks the environment it was authored in.** Absolute paths,
   personal names, or the skill-author's own project details must not appear in anything a
   skill ships — `python-project`'s `check_leakage` scanner exists for exactly this, and
   any new skill with a `template/` needs the same discipline even without the same tool.

## Before adding a fifth top-level skill
Check whether the thing being added is actually a new skill, or a reference/subskill that
belongs inside an existing one — `webapp-project`'s `references/` directory is where that
decomposition already happens (one skill, many focused reference docs) rather than a
"skill of skills" with multiple `SKILL.md` files competing for the same trigger phrases.
Split out a genuinely separate, stack-agnostic top-level skill only when the content is
useful independent of any one existing skill's stack.
