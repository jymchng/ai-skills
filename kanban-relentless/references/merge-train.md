# Merge train and conflict playbook

The worker/CI split this playbook assumes: implementers run only focused local
tests, the merge owner deconflicts and merges, and the full suite runs on CI.
See [test-and-merge-policy.md](test-and-merge-policy.md).

## 1. Snapshot the queue

```bash
gh pr list --repo <owner>/<repo> --state open --limit 50 \
  --json number,title,headRefName,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup
```

Summarize each PR as one row: number, head SHA, checks, mergeable/state, review.

## 2. Classify

| State | Meaning | Action |
| --- | --- | --- |
| `CLEAN` | up to date, no conflicts, checks pass | merge |
| `BEHIND` | no conflicts but base moved | update branch, wait, merge |
| `BLOCKED` | protection or pending checks | read the reason |
| `DIRTY` / `CONFLICTING` | textual conflicts | resolve in a worktree |
| failing checks | red | fix on the PR branch |

## 3. Update in parallel, merge in series

Updating several branches in parallel is safe and saves wall-clock time:

```bash
printf '%s\n' 75 68 74 | xargs -P3 -I{} gh pr update-branch {} --repo <owner>/<repo>
```

Merging must be serialized. After each merge, the remaining branches can become
`BEHIND` again. Use one merge owner and re-check before each merge.

```bash
gh pr checks <n> --repo <owner>/<repo> --watch
gh pr merge <n> --repo <owner>/<repo> --merge
```

`--admin` does **not** reliably bypass a strict "require branches to be up to
date" rule; if it fails with `required status checks are expected`, update the
branch and let checks run instead of forcing.

## 4. Resolve a conflict

```bash
git -C <repo> fetch origin
git -C <repo> worktree add <wt> -b <pr-branch> origin/<pr-branch>
cd <wt>
git merge origin/main
# resolve, keeping both sides' intent
git add <files>
git commit --no-edit
gofmt -w <changed-go-files>
go build ./... && go vet ./...
go test ./<packages touched by the conflict>   # focused, not the full suite
git push origin <pr-branch>        # normal push; full suite runs on CI
```

Never `git push --force` a shared branch.

Conflict-resolution principles:

- Read both sides and the PR description; do not blindly take `--ours`.
- Combine independent features (e.g. keep approximate counting **and** comment
  stats **and** stable ordering in the same query function).
- When two sides rename/replace the same API, keep the newer main API and port
  the PR's unique behavior onto it.
- Re-run the focused test that motivated each side.

## 5. Migration number collisions

Every PR that adds a migration can pick the same next number. `cmd/migrate`
tracks only the numeric version, so the second merge can be silently skipped.

Before merging a batch:

```bash
git ls-tree --name-only origin/main migrations/ | sort | tail -10
gh pr view <n> --json files | grep migrations/
```

If two open PRs share a number, renumber all but the first-to-merge (e.g.
`000019` stays, `000020` and `000021` move up), update docs/tests that mention
the filename, re-run the migration on a fresh DB, and push normally.

After a batch merge, verify the applied set:

```sql
SELECT version FROM schema_migrations ORDER BY version;
```

## 6. Local merge train (when individual PRs race forever)

When every PR is green but branch protection keeps rejecting them because main
moves, build one integration branch:

```bash
git -C <repo> worktree add <wt> -b merge-train origin/main
cd <wt>
for n in <ordered-pr-numbers>; do
  git merge --no-ff --no-edit origin/<branch-n> || break
  # resolve conflicts, git add, git commit --no-edit
done
# run focused tests for the merged areas on a fresh throwaway DB
go test ./<affected packages>
# web build if web changed; the FULL suite runs on CI after pushing
# push the train and open ONE pull request
git push origin merge-train
gh pr create --base main --head merge-train --title 'Merge the outstanding PR queue' ...
# watch CI, then merge
```

When the train merges, the individual PRs are recorded as merged because their
commits are in the base branch. State that in the train PR body.

## 7. Verify and clean

```bash
gh pr list --state open          # expect empty or only genuinely blocked PRs
git log --oneline -5 origin/main
git worktree list
docker ps -a
```

Remove every merged worktree and branch, drop throwaway databases and
containers, and kill leftover test processes. Never remove a worktree a running
agent still owns.
