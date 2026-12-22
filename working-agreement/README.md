# working-agreement

An Agent Skill that teaches an agent a set of working rules it can apply to any git
repository: how to track an owner's instructions, keep work safe, coordinate several
agents, test, release and report.

## What it contains

| Piece | Purpose |
| --- | --- |
| `SKILL.md` | The rules in short, how to apply them to a repository, and the working loop |
| `references/` | One file per topic: private files, git and worktrees, tests and releases, delegation, findings and reports, safety |
| `templates/` | The three private files, and a section for `AGENTS.md` or `CLAUDE.md` |
| `scripts/init_workspace.py` | Creates the private files and makes sure git ignores them |
| `scripts/check_worktree.py` | Says whether a worktree can be deleted without losing work. Deletes nothing |

## Install

Copy the `working-agreement/` directory into your agent's skills directory (for Claude
Code: `~/.claude/skills/` or a project's `.claude/skills/`). Keep the directory name.

## Use

Ask for it in your own words, for example: "Apply our working agreement to this repo", or
"Keep a private answers log here". Or run the scripts yourself:

```bash
python3 scripts/init_workspace.py --repo /path/to/repo           # set up
python3 scripts/init_workspace.py --repo /path/to/repo --check   # change nothing, only check
python3 scripts/check_worktree.py /path/to/worktree --into origin/main
```

## Validate

Python 3.9 or later and git, no packages:

```bash
python3 -m unittest discover -s tests
```

## Limitations

- The rules are for an agent to follow; only the two scripts check anything.
- A repository's own rules win over this skill, and it grants no permissions.
- "Private" means not committed. The files are plain text on the machine: no secrets.
- `check_worktree.py` finds processes that use a worktree on Linux only, and cannot
  recognise work that was squash-merged.
