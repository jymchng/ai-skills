---
name: kanban-relentless
description: "Runs a relentless multi-agent delivery loop on a KanbanOS board: deploys KanbanOS, subscribes an orchestrator to card transition events, dispatches implementation subagents, keeps a minimum number of agents busy without exceeding a hard session budget, and requires every card to end in a merged PR with passing CI. Use when asked to orchestrate a Kanban board, keep agents working on cards, parallelize implementation/review/merge work, manage a KanbanOS deployment, clean up stale worktrees/processes, or apply 'never idle' delivery rules."
---

# Kanban Relentless

This skill is a complete operating manual for running a **relentless, budgeted, multi-agent delivery loop** on top of a [KanbanOS](../../../) board. It is written for an agent that can spawn subagents and run shell commands.

The loop has four jobs:

1. **Deploy and operate KanbanOS** (API, worker, web, Postgres).
2. **Keep a minimum number of subagents busy** by handing them cards, reusing finished sessions before spawning new ones.
3. **Turn every card into a merged PR with passing CI**.
4. **Keep the workspace clean** (worktrees, branches, temp databases, containers, processes).

Read the whole file before starting. Load the reference files when the matching stage needs more detail.

---

## Non-negotiable rules

These are the contract. Copy them verbatim into every subagent prompt where relevant.

| Rule | Default | Meaning |
| --- | --- | --- |
| **Hard budget** | `MAX_TOTAL = 15` | Never spawn more than 15 subagents *altogether* in one session. The cap is cumulative, not concurrent. Track it in a ledger. |
| **Minimum active** | `MIN_ACTIVE = 10` | At all times, try to have at least 10 subagents non-idle. Reach it by **reusing idle sessions**, never by exceeding `MAX_TOTAL`. |
| **Merged PR** | required | Every card must end in a **merged PR** to the GitHub repo with **passing CI**. A local commit is not done. |
| **Targeted local tests** | required | An implementer tests only the files/packages it changed locally. It does **not** run the full suite. The orchestrator deconflicts with the base branch and the **full suite runs on CI** before merge. |
| **Never idle** | required | After every completion, check the idle count and assign the next card. If no card is left, author new performance/ergonomics cards. |
| **Clean as you go** | required | Delete stale worktrees and merged branches, stop temp DBs/containers, kill leftover test processes. Never delete a worktree a running agent still owns. |
| **Throwaway DBs** | required | Integration tests run against a database you create and drop. Never against the deployed KanbanOS database. |
| **No secrets** | required | Never print, log, commit or paste API keys, tokens or credential-store contents. Reference an env file by path instead. |
| **No force-push** | required | Update branches by merging the base branch; never rewrite a shared branch. |

When two rules collide, **the hard budget wins**, then **the merged-PR rule**, then **minimum active**. Explain the trade-off in your report.

---

## Stage 0 - Preflight

Check the environment before touching anything:

```bash
id
which git gh go docker node npm pnpm python3
gh auth status
docker version --format '{{.Server.Version}}'
docker compose version
```

Record:
- the repository root you will work in,
- whether `gh` is authenticated for the target repo,
- the current subagent ledger (`SPAWNED`, `ACTIVE`, `IDLE`),
- any pre-existing worktrees, containers or test processes.

If `gh` is not authenticated, stop and ask for credentials. Do not guess.

---

## Stage 1 - Deploy KanbanOS

Use the repository's own README/Makefile as the source of truth. The generic Compose flow is:

```bash
cd <kanbanos-repo>
docker compose up -d postgres

# Apply every migration, including the demo seed. Do not use a -seed flag
# unless the current migrate binary actually defines it.
docker compose run --rm migrate \
  -database "postgres://kanbanos:kanbanos@postgres:5432/kanbanos?sslmode=disable" up

docker compose up -d --no-deps server worker web
docker compose ps
```

Default ports from the repository's `docker-compose.yml`:

| Service | Port |
| --- | --- |
| REST/WebSocket API | `8080` |
| Web UI (nginx) | `3000` |
| Server metrics | `9090` |
| Worker metrics | `9091` |
| PostgreSQL | `5432` |

Verify, do not assume:

```bash
curl -fsS http://localhost:8080/api/v1/health
curl -sS -X POST http://localhost:8080/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"tenant_slug":"<demo-tenant>","username":"<demo-user>","password":"<demo-password>"}'
```

Use the demo credentials documented by the KanbanOS README of the checkout in front of you, or create your own tenant. Never hardcode a password you have not verified.

If the deployment is already running, do not redeploy it just to look busy. Check health and reuse it.

---

## Stage 2 - Learn the board through the API

Do not hardcode board, workspace or node ids. Discover them:

```bash
TOKEN=$(curl -sS -X POST "$API/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"tenant_slug":"...","username":"...","password":"..."}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["token"])')

curl -sS -H "Authorization: Bearer $TOKEN" "$API/boards"
curl -sS -H "Authorization: Bearer $TOKEN" "$API/tasks?limit=100"
```

From the board record take `id`, `workspace_id`, `owner_node_id`, `workflow_key`, `columns`, `task_types`.

Exact endpoint and payload recipes live in [references/kanbanos-api.md](references/kanbanos-api.md).

---

## Stage 3 - Build the subagent ledger

Keep a table like this in your working notes and update it after every spawn or completion:

| Session id | Project | Current card | State | Spawn order |
| --- | --- | --- | --- | --- |
| `ses_...` | KanbanOS | #41 | working | 1 |
| `ses_...` | FDX | parity-input | working | 2 |
| `ses_...` | - | - | idle | 3 |

Decision procedure after every completion:

1. Mark the finished session **idle**.
2. If `ACTIVE < MIN_ACTIVE` (or an unassigned card exists), **reuse an idle session** with a follow-up prompt. Reuse does **not** increase `SPAWNED`.
3. Only if there is no idle session and `SPAWNED < MAX_TOTAL`, spawn a new one.
4. If there are no cards left, author new performance/ergonomics cards first (Stage 6).
5. Every child prompt ends with: `Do not spawn subagents.` unless that child is an explicitly budgeted orchestrator.
6. Reserve slots: if an orchestrator may need helpers, subtract that reserve before spawning more.

Details and worked examples: [references/subagent-budget.md](references/subagent-budget.md).

---

## Stage 4 - Orchestrator subscription loop

The orchestrator is a long-lived subagent that reacts to card transitions.

```bash
# 1. Subscribe to transitions on one board
curl -sS -X POST "$API/agent/subscriptions" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"orchestrator-transitions","event_types":["task.transitioned"],
       "board_id":"<board-id>"}'

# 2. Read deliveries by cursor
curl -sS -H "Authorization: Bearer $TOKEN" \
  "$API/agent/events?subscription_id=<sub>&cursor=<n>&limit=50"

# 3. Ack each delivery after handling it
curl -sS -X POST -H "Authorization: Bearer $TOKEN" \
  "$API/agent/events/<delivery-id>/ack"
```

Orchestrator rules:

- **Deduplicate** by delivery id *and* by `(task_id, new_state)`.
- Act only on actionable states (`ready`, `implementation`, `review`, `testing`). Ignore terminal states unless the card needs a follow-up.
- Spawn **one** implementation agent per card. The child gets the card id, number, title, description, board id and an isolated worktree.
- After the child reports, post a concise result comment, then apply the next transition using the card's **real** keys from `GET /tasks/{id}/transitions`.
- If a transition is guarded on a field (commonly `pr_url`), record that field first, then transition. Never fake a guard.
- Run bounded: a maximum number of deliveries, children or minutes, then report. Do not loop forever.
- If the subscription is no longer needed, pause or delete it; otherwise leave it and say so.

---

## Stage 5 - Worker contract

Every implementation subagent gets this contract:

```text
You are working on KanbanOS card #<n>: <title> (id <uuid>).

Work in your own worktree from current origin/main:
  git -C <kanbanos-repo> worktree add <worktree-root>/card-<n> -b card-<n>-<slug> origin/main

Rules:
- Read the repo's AGENTS.md first.
- Implement the card exactly; do not expand scope.
- Test ONLY what you changed, locally: gofmt on changed Go files, go vet on affected
  packages, `go test ./<changed packages>` (never `go test ./...`), and only the
  changed Vitest files (never the full web suite). A web typecheck is allowed.
- Do NOT run the full suite locally: no full `go test ./...`, no full integration
  suite, no full Vitest run, no full visual-regression run.
- If a focused integration test is genuinely required, run it only against a
  throwaway database you create and drop. Never the deployed DB.
- Commit locally, push the branch, and open a PR against the target branch
  (main, or dev if the user/repo uses it).
- Do NOT merge the PR and do NOT deconflict with the base branch. The orchestrator
  owns that: it merges the base branch into your PR branch, resolves conflicts,
  and merges only after the FULL suite passes on CI.
- After the orchestrator merges: remove your worktree, delete the merged branch,
  stop temp containers/processes, and report.
- Do not spawn subagents.

Report: PR URL, branch/commit, the exact targeted test commands and output,
before/after measurements if performance, and cleanup done.
```

If the card is intentionally local-only, say so explicitly; otherwise the default is a merged PR.

The full policy and evidence template: [references/test-and-merge-policy.md](references/test-and-merge-policy.md).

---

## Stage 6 - Authoring cards

Every card has:

```markdown
Title: <imperative, specific>
Context: <why this matters; what users/agents see today>
Acceptance criteria:
- [ ] <observable behavior>
- [ ] <test or measurement>
- [ ] <error/empty/loading state>
Scope: <what not to touch>
Evidence required: <test output, EXPLAIN, screenshot, benchmark>
```

Type-specific requirements:

- **Performance:** a before/after measurement, a benchmark or `EXPLAIN` before/after, and the dataset size. "Faster" without a number is not a card.
- **Ergonomics:** empty, loading, error and success states; keyboard path; ARIA/focus behavior; a test for each.
- **Correctness/security:** a failing test first, tenant scoping, and a negative case.
- **Docs/test-only:** the exact command that proves it.

When the board runs dry, create cards from:
- open review findings left non-blocking,
- benchmark/query-plan gaps,
- TODO/FIXME and "known gaps" docs,
- competitor research (Linear, Jira, Asana, Trello and similar products): keyboard-first flows, cycles/sprints, triage, analytics, workload, saved views, offline/PWA, templates, bulk actions, dependencies, automation.

Research-derived cards must cite what they borrowed and why it fits KanbanOS.

---

## Stage 7 - Merge operations

One agent should own the merge queue. Concurrent mergers race on the "branch must be up to date" rule.

The merge owner is also the **deconflict owner**: it merges the base branch into each PR
branch, resolves conflicts, keeps migration numbers unique, and merges only after the
**full CI suite** passes. Target `main` by default, or `dev` when the user/repo uses a
development branch - one target, never both.

For every open PR collect:

```bash
gh pr list --repo <owner>/<repo> --state open --limit 50 \
  --json number,title,headRefName,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup
```

Triage:

| State | Action |
| --- | --- |
| `CLEAN` + checks pass | Merge now. |
| `BEHIND` + checks pass | Update branch (`gh pr update-branch <n>`), wait for checks, merge. |
| `BLOCKED` | Read the reason: pending checks, required review, or branch protection. |
| `DIRTY`/`CONFLICTING` | Resolve conflicts in a worktree, run tests, push normally. |
| Failing checks | Fix or send back to the owning card agent. Never merge red. |

Detailed playbook, including the local merge-train technique and migration-number collisions: [references/merge-train.md](references/merge-train.md). The worker/CI split is in [references/test-and-merge-policy.md](references/test-and-merge-policy.md).

---

## Stage 8 - Cleanup

After every merge, and at least once per batch:

```bash
# Worktrees and branches
git -C <repo> worktree list
git -C <repo> worktree remove --force <merged-worktree>
git -C <repo> branch -d <merged-branch>
git -C <repo> worktree prune

# Containers and temp DBs
docker ps -a --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
docker rm -f <temp-db-container>

# Processes
ps -eo pid,etime,cmd --sort=etime | grep -E 'fdx-session|kanbanos-(server|worker)|go test|vitest|merge-loop' | grep -v grep

# Deployed DB sanity (only after deleting test leftovers)
# SELECT workspace_id,next_number FROM workspace_sequences;
# SELECT number,id,title FROM tasks WHERE number > <real-max>;
```

Rules:
- Never remove a worktree or branch a running agent still owns.
- Drop every throwaway database you created.
- If a test polluted the deployed DB, delete the test rows, delete orphan `workflow_instances`/`workflow_transition_history`, then reset `workspace_sequences.next_number` to `max(real number)+1`.
- Keep the deployed server/worker/postgres containers.

---

## Stage 9 - Report

End each round with a compact report:

```text
Budget: SPAWNED <n>/MAX_TOTAL, ACTIVE <n>, IDLE <n>
Cards:   created ..., in progress ..., merged ...
PRs:     merged (<commits>), blocked (<reasons>)
FDX:     parity tasks merged ...
Cleanup: worktrees removed, temp DBs dropped, processes killed
Blockers: ...
```

A claim without evidence is not a result. Include the PR URL, merge commit, check status or test output.

---

## Anti-patterns

- Spawning a new agent while an idle one could take the card.
- Claiming "10 active" by counting completed sessions.
- Merging without watching CI.
- Running integration tests against the deployed database.
- Leaving test cards or inflated workspace sequences behind.
- Three PRs each adding migration `000019`.
- Force-pushing a shared branch to beat the up-to-date rule.
- Keeping a worktree "just in case" after its PR merged.
- Editing a historical migration instead of adding a new one.
- Reporting a local commit as "done" when the card requires a merged PR.
- An implementer running the full suite locally instead of its changed files.
- An implementer merging its own PR or deconflicting with the base branch.
- Merging before the full CI suite is green.
