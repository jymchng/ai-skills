# Regular cleanup

Cleanup is part of the loop, not a finale. A relentless session creates worktrees,
branches, databases, containers, logs and background scripts faster than it closes them.
Left alone they fill the disk, confuse `git`, make merges flaky and leak credentials.

## Cadence

Run a cleanup pass:

- after every merge batch or merge train,
- before starting a new batch of cards,
- when a build fails with "No space left on device",
- at the end of a session,
- any time `git worktree list` or `docker ps -a` has grown noticeably.

Keep a short cleanup note in the round report.

## 1. Prove ownership before deleting

For every worktree/branch/container/process ask:

1. Is a PR for it **MERGED** or **CLOSED**?
2. Is any running agent or process using it?

Only when (1) is true **and** (2) is false is it a cleanup candidate.

```bash
gh pr view <n> --repo <owner>/<repo> --json state,mergeCommit
ps -eo pid,etime,cmd | grep -E '<worktree-path>|<process-name>' | grep -v grep
lsof +D <worktree-path> 2>/dev/null | head
```

If the PR is OPEN, or a process owns the path, **preserve it** and say why.

## 2. Worktrees

```bash
git -C <repo> fetch origin --prune
git -C <repo> worktree list
```

For each candidate:

```bash
git -C <worktree> status --porcelain          # inspect, don't assume
git -C <repo> worktree remove <worktree>      # refuses if files would be lost
git -C <repo> worktree prune
```

If removal refuses, there are local changes. Inspect them:

- unique work → commit it, push it, or save a patch (`git diff > /data/tmp/preserved-<name>.patch`),
- only regenerable junk (`node_modules`, `dist`, caches) → `--force` is acceptable **after** confirming the PR is merged and no process owns it,
- open PR or unmerged work → keep the worktree.

Never force-remove a worktree you have not inspected.

## 3. Branches

```bash
git -C <repo> branch -vv
git -C <repo> branch -d <merged-branch>       # refuses if not merged
git -C <repo> branch -D <branch>              # only after proving it is merged/contained
git -C <repo> fetch --prune                   # drop deleted remote-tracking refs
```

Keep branches for OPEN PRs, unmerged work and anything ambiguous.

## 4. Throwaway databases and containers

```bash
docker ps -a --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
docker volume ls
```

- Drop only databases you or your agents created (`kanbanos_<card>`, `review_<n>`, …).
- Remove their containers/volumes.
- **Never** stop, drop or recreate the deployed Postgres/server/worker/web stack.
- If a database name is ambiguous, leave it and report it.

## 5. Processes

Look for leftovers of test and dev commands:

```bash
ps -eo pid,etime,cmd --sort=etime | \
  grep -E 'fdx-session|kanbanos-(server|worker)|go test|vitest|vite|merge-loop|jest' | grep -v grep
```

Stop only clearly stale ones you or your agents started. Prefer graceful termination,
then kill the process group. Do not kill a running agent's test.

## 6. Scripts, logs and secrets

Finished merge loops leave scripts, logs, PR notes and sometimes tokens under
`/data/tmp/orch`, `/data/tmp/opencode` or similar.

- Check whether a running process still holds a file (`lsof <file>` / `fuser`) before deleting.
- Delete stale token/secret-bearing files.
- Never print secret values; report filenames only.
- Keep active logs and anything a running loop needs.

## 7. Board hygiene

If tests wrote into the board:

- cancel/delete the test cards through the API,
- remove orphan `workflow_instances` / `workflow_transition_history` rows,
- reset `workspace_sequences.next_number` to `max(real number)+1`,
- tell the operator what was removed.

Do not edit the deployed database by hand without approval.

## 8. Report

```text
Cleanup:
  worktrees removed:   <n>   (kept: <n> for open PRs / active agents)
  branches deleted:    <n>
  containers/DBs:      <n>   (deployed stack preserved)
  processes stopped:   <n>
  artifacts removed:   <n>   (secret-bearing files: filenames only)
  preserved:           <list with reasons>
```

## Anti-patterns

- Removing a worktree while its agent is still running.
- Deleting a branch because it "looks old" without checking its PR.
- Force-removing without inspecting the local diff first.
- Dropping the deployed database, or one you cannot prove is a test DB.
- Killing all `go test`/`vitest` processes blindly.
- Leaving test cards or inflated workspace sequences on the board.
- Printing a token while "cleaning up" its file.
- Cleaning only at the end, after the disk is already full.

## Quick checklist

```text
[ ] fetch --prune
[ ] worktree list -> inspect each candidate
[ ] PR state checked for every branch
[ ] running processes checked
[ ] merged worktrees removed / pruned
[ ] merged branches deleted
[ ] throwaway DBs and containers removed
[ ] stale test processes stopped
[ ] stale scripts/logs/secret files removed
[ ] board test data cleaned, sequence sane
[ ] deployed stack untouched
[ ] cleanup reported
```
