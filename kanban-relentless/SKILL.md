---
name: kanban-relentless
description: "Runs a relentless multi-agent delivery loop for any software project from a Kanban board: subscribes an orchestrator to card transition events, dispatches implementation subagents, keeps a minimum number of agents busy without exceeding a hard session budget, and requires every card to end in a merged PR with passing CI. Works with any repository, language and test runner; KanbanOS is the board it documents. Use when asked to orchestrate a Kanban board, keep agents working on cards, parallelize implementation, review and merge work, clean up stale worktrees or processes, or apply 'never idle' delivery rules."
---

# Kanban Relentless

This skill is a complete operating manual for running a **relentless, budgeted, multi-agent delivery loop** for any software project. It is written for an agent that can spawn subagents and run shell commands.

The loop has four jobs:

1. **Keep the board running** and read the work from it.
2. **Keep a minimum number of subagents busy** by handing them cards, reusing finished sessions before spawning new ones.
3. **Turn every card into a merged PR with passing CI**.
4. **Keep the workspace clean** (worktrees, branches, temp databases, containers, processes).

Two things are separate throughout:

- **The project**: the repository the cards are about. Any language, any test runner. Its own
  `AGENTS.md`, `CONTRIBUTING.md` and CI say how to build, test and merge it.
- **The board**: where the cards live. This skill documents
  [KanbanOS](https://github.com/jymchng/kanbanos-platform). With another board, keep the rules
  and stages, and use that board's API for listing cards, transitions, comments and events. If
  it has no events, poll its card list instead.

Read the whole file before starting. Load the reference files when the matching stage needs more detail.

---

## Non-negotiable rules

These are the contract. Copy them verbatim into every subagent prompt where relevant.

| Rule | Default | Meaning |
| --- | --- | --- |
| **Hard budget** | `MAX_TOTAL = 15` | Never spawn more than 15 subagents *altogether* in one session. The cap is cumulative, not concurrent. Track it in a ledger. |
| **Minimum active** | `MIN_ACTIVE = 10` | At all times, try to have at least 10 subagents non-idle. Reach it by **reusing idle sessions**, never by exceeding `MAX_TOTAL`. |
| **Merged PR** | required | Every card must end in a **merged PR** to the GitHub repo with **passing CI**. A local commit or an opened PR is not done. |
| **Orchestrator owns merge outcomes** | required | The orchestrator is accountable for draining the PR queue: deconflict, review/triage, keep migration numbers unique, run the full suite on CI, and merge the good PRs. It does not stop at "PR opened". |
| **Targeted local tests** | required | An implementer tests only the files/packages it changed locally. It does **not** run the full suite. The orchestrator deconflicts with the base branch and the **full suite runs on CI** before merge. |
| **Never idle** | required | After every completion, check the idle count and assign the next card. If no card is left, author new performance/ergonomics cards. |
| **Regular cleanup** | required | Clean up on a cadence - after every merge batch and before starting new cards - not just at the end: stale worktrees, merged branches, throwaway DBs, test containers, leftover processes and stale scripts/logs. Never delete a worktree a running agent still owns. Full checklist: [references/cleanup.md](references/cleanup.md). |
| **Throwaway DBs** | required | Integration tests run against a database you create and drop. Never against a deployed database, the board's included. |
| **No secrets** | required | Never print, log, commit or paste API keys, tokens or credential-store contents. Reference an env file by path instead. |
| **No force-push** | required | Update branches by merging the base branch; never rewrite a shared branch. |

When two rules collide, **the hard budget wins**, then **the merged-PR rule**, then **minimum active**. Explain the trade-off in your report.

---

## Stage 0 - Preflight

Check the environment before touching anything:

```bash
id
which git gh python3 curl      # plus whatever the project needs
gh auth status
docker version --format '{{.Server.Version}}'   # only if the board or the tests need it
```

Record:
- the project's repository root and the branch its PRs target,
- its commands, from its own docs and CI files: format, lint, build, targeted test, full suite,
- its shared numbered or generated files (migrations, lockfiles, generated code), which parallel
  PRs will collide on,
- whether `gh` is authenticated for the target repo,
- the current subagent ledger (`SPAWNED`, `ACTIVE`, `IDLE`),
- any pre-existing worktrees, containers or test processes.

If `gh` is not authenticated, stop and ask for credentials. Do not guess.

---

## Stage 1 - Get the board running

If the board already runs, check its health and reuse it. Do not redeploy it to look busy.

If it does not, deploy it by its own README or Makefile; that is the source of truth. How to
start KanbanOS with Docker Compose, its default ports and the health check are in
[references/kanbanos-api.md](references/kanbanos-api.md#deploying).

Verify that you can sign in before you continue. Use credentials the operator gave you or
the demo ones its README documents. Never hardcode a password you have not verified.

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
| `ses_...` | `<project>` | #41 | working | 1 |
| `ses_...` | `<project>` | #42 | working | 2 |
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
You are working on <project> card #<n>: <title> (id <uuid>).

Work in your own worktree from the current base branch:
  git -C <repo> worktree add <worktree-root>/card-<n> -b card-<n>-<slug> origin/<base>

Rules:
- Read the repo's AGENTS.md first.
- Implement the card exactly; do not expand scope.
- Test ONLY what you changed, locally: <format command> and <lint command> on the
  changed files, and <targeted test command> for the changed packages or files.
  A build or typecheck is allowed.
- Do NOT run the full suite locally: not <full test command>, no full integration,
  end-to-end or visual run.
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

- **Performance:** a before/after measurement (benchmark, profile, query plan) and the size of the data. "Faster" without a number is not a card.
- **Ergonomics:** for a UI, the empty, loading, error and success states, the keyboard path and focus behavior; for a CLI or API, the messages, exit codes and errors. A test for each.
- **Correctness/security:** a failing test first, access checks where they apply, and a negative case.
- **Docs/test-only:** the exact command that proves it.

When the board runs dry, create cards from:
- open review findings left non-blocking,
- benchmark/query-plan gaps,
- TODO/FIXME and "known gaps" docs,
- research into comparable products and what their users rely on.

Research-derived cards must cite what they borrowed and why it fits the project.

---

## Stage 7 - Merge operations

The orchestrator's end goal is **high-quality PRs merged**, not PRs opened. Treat the merge
queue as the primary work queue and keep draining it until it is empty or every remaining
PR has a documented, real blocker.

One agent should own the merge queue. Concurrent merge owners race on the "branch must be
up to date" rule and can keep every PR stuck in BEHIND forever; prefer one merge owner, or
give each owner a disjoint PR set and accept that they must re-sync after each other's
merges.

The merge owner is also the **deconflict owner**: it merges the base branch into each PR
branch, resolves conflicts, keeps shared numbers (such as migrations) unique, and merges only
after the **full CI suite** passes. Target `main` by default, or `dev` when the user/repo
uses a development branch - one target, never both.

### Quality gates before any merge

- The PR has a clear, scoped change and a description that matches the diff.
- It has at least one independent review (or the merge owner has reviewed it when no
  reviewer exists), and blocking findings are fixed or explicitly deferred with reasons.
- The **full CI suite** is green on the final head - not a subset, not an earlier head.
- Migration/file numbers are unique against the base branch.
- No secrets, debug leftovers, or unrelated changes.
- Docs/CHANGELOG are updated when behavior changes.
- Conflict resolutions keep both sides' intent; re-run the focused tests for each
  conflicted area after resolving.

### Merge queue protocol

1. Snapshot the queue (`gh pr list` with mergeable, mergeStateStatus, reviewDecision,
   statusCheckRollup).
2. Classify each PR: ready, needs review, needs fix, needs re-sync, or blocked.
3. Fix or send back the blockers; re-review after every push.
4. Merge **one at a time**, re-syncing the next PR after each merge.
5. If the queue races faster than it drains, switch to a **merge train** (one integration
   branch containing the ready PRs, merged as a single PR) instead of fighting the
   up-to-date rule.
6. After the batch: verify `main`, confirm the PRs are MERGED, and clean up worktrees,
   branches, temp DBs and processes.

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

Detailed playbook, including the local merge-train technique and collisions of numbered files: [references/merge-train.md](references/merge-train.md). The worker/CI split is in [references/test-and-merge-policy.md](references/test-and-merge-policy.md).

---

## Stage 8 - Cleanup

Cleanup is a recurring duty, not a final step. Do it after every merge batch, before starting new cards, when the disk fills, and at the end of a session. The full decision procedure - what is safe to remove, how to prove ownership, and what must be preserved - is in [references/cleanup.md](references/cleanup.md).

After every merge, and at least once per batch:

```bash
# Worktrees and branches
git -C <repo> worktree list
git -C <repo> fetch origin
git -C <worktree> status --porcelain                              # must print nothing
git -C <repo> merge-base --is-ancestor <branch> origin/<base>     # must succeed (not after a squash merge)
git -C <repo> worktree remove <merged-worktree>                   # refuses if files would be lost
git -C <repo> branch -d <merged-branch>                          # refuses if not merged
git -C <repo> worktree prune

# Containers and temp DBs
docker ps -a --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
docker rm -f <temp-db-container>

# Processes: look for leftovers of the project's test and dev commands
ps -eo pid,etime,cmd --sort=etime | grep -E '<test runner>|<dev server>' | grep -v grep
```

Rules:
- Never remove a worktree or branch a running agent still owns.
- Never add `--force` to `worktree remove`, or use `branch -D`. If git refuses, there is work in it: look at it, commit and push it, or ask.
- Remove containers and stop processes only if this session or its agents started them. Name them so that you can tell.
- Drop every throwaway database you created.
- If a test wrote into the board, cancel or delete the test cards through its API, and tell the operator. Do not edit its database by hand without their approval.
- Keep the board and every deployed service running.

---

## Stage 9 - Report

End each round with a compact report:

```text
Budget: SPAWNED <n>/MAX_TOTAL, ACTIVE <n>, IDLE <n>
Cards:   created ..., in progress ..., merged ...
PRs:     merged (<commits>), blocked (<reasons>)
Cleanup: worktrees removed, temp DBs dropped, processes killed
Blockers: ...
```

A claim without evidence is not a result. Include the PR URL, merge commit, check status or test output.

---

## Anti-patterns

- Spawning a new agent while an idle one could take the card.
- Claiming "10 active" by counting completed sessions.
- Merging without watching CI.
- Running integration tests against a deployed database.
- Leaving test cards behind on the board.
- Three PRs each adding a migration with the same number.
- Force-pushing a shared branch to beat the up-to-date rule.
- Keeping a worktree "just in case" after its PR merged.
- Editing a migration that has already been applied instead of adding a new one.
- Forcing a worktree away because git refused to remove it.
- Re-running CI until a flaky test passes.
- Reporting a local commit as "done" when the card requires a merged PR.
- An implementer running the full suite locally instead of its changed files.
- Treating an opened PR as the deliverable and walking away.
- Several merge owners racing each other and keeping every PR permanently BEHIND.
- Leaving approved, green PRs open because "the branch keeps moving" instead of using a merge train.
- Merging without an independent review or with unresolved blocking findings.
- Declaring the queue drained while a PR is still open without a documented blocker.
- An implementer merging its own PR or deconflicting with the base branch.
- Merging before the full CI suite is green.
