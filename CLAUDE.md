# CLAUDE.md

Claude-specific notes for this repository. The rules themselves live in
[`AGENTS.md`](AGENTS.md) — read that first, and treat it as authoritative if the two files
ever disagree. This file only says what a Claude Code session does differently.

## Isolate skill work in a worktree

Before editing anything under a skill directory, enter a worktree for that skill's branch
(`EnterWorktree`, or an equivalent `git worktree add` at `~/ai-skills-wt/<branch-name>` if
working outside Claude Code's own tooling). Do not edit `python-project/`,
`webapp-project/`, `vulnerabilities-scan/` or `rust-web-backend/` directly from a checkout
of `main` — every merged change here went through a branch and a PR; there is no
"quick fix straight to main" exception, including for a root-level file.

## Skill discovery and invocation

A skill in this repository is invoked the same way any Claude Code skill is: by its
`name:` frontmatter (`/python-project`, `/webapp-project`, …) or by a request matching its
`description`. Loading a skill's `SKILL.md` does not load its `references/` automatically —
those are read on demand, per the stage at hand, exactly as each skill's own `SKILL.md`
instructs. Do not pre-read every reference file "to be safe"; it wastes the context budget
the skill's own design assumes you'll keep free.

## What to check before answering "done" on a skill change

1. The specific skill's own validator (see `AGENTS.md`'s "Validating a change" table) runs
   and exits clean — not just that it was invoked.
2. If `template/` content changed, render or copy it out and confirm the result actually
   runs the skill's own toolchain (`uv run nox`, `pnpm check && pnpm build`, …) — a
   validator checks structure, not that the rendered project works.
3. If `SKILL.md` changed, its frontmatter `name` still matches the directory and its
   `description` is still under the platform's character limit.
4. Commit messages explain *why*, matching this repository's existing log — read
   `git log --oneline -10` before writing one if the convention is unclear.

## Background-job sessions specifically

A background session working on a skill here should: isolate in a worktree, do the work,
run that skill's validator, commit, push, and open a PR — then report the PR URL. Merging
into `main` without being explicitly told to is not assumed, even for a background session
that pushed its own branch; see `AGENTS.md`'s "never push directly to `main`" rule, which
holds regardless of how the session was started.
