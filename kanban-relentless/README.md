# kanban-relentless

An Agent Skill for running a **relentless, budgeted multi-agent delivery loop** on top of
a Kanban board, for any software project.

The project can use any language and test runner: the skill takes its commands from the
project's own docs and CI. The board it documents is
[KanbanOS](https://github.com/jymchng/kanbanos-platform); with another board, use that
board's API in its place.

## What it covers

- Reusing a running board, or deploying KanbanOS with Docker Compose.
- Discovering boards, workspaces and nodes through the API instead of hardcoding ids.
- Subscribing an orchestrator to `task.transitioned` events, consuming deliveries by
  cursor and acking them.
- Dispatching implementation subagents per card while keeping a **minimum number active**
  and never exceeding a **hard cumulative budget**.
- Making every card end in a **merged PR with passing CI**: implementers run only
  focused local tests, the orchestrator deconflicts and merges, and the full suite runs
  on CI before merge.
- Authoring new performance/ergonomics cards when the board runs dry.
- Merge-train operation, coordination of numbered files such as migrations, conflict resolution and cleanup
  of stale worktrees, branches, temp databases, containers and processes.

## Install

Copy the `kanban-relentless/` directory into your agent's skills directory (the exact
location depends on the agent). The directory name must stay `kanban-relentless` because
`SKILL.md`'s `name` frontmatter must match it.

## Validate

Standard library only:

```bash
python3 tests/validate_skill.py
```

## Limitations

- Requires an agent runtime that can spawn and reuse subagents.
- The API recipes are for KanbanOS. Another board needs its own calls, and polling if it
  has no events.
- Requires a running board and GitHub CLI auth for
  the merge parts.
- The budget defaults (15 total, 10 active) are policy, not platform limits; change them
  only if the operator says so.
- No secrets are shipped. Gateway/API configuration must come from the operator's
  environment.
