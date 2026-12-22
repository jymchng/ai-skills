# Test and merge policy

The split is deliberate:

- **Implementer:** proves the changed files work, locally.
- **Merge owner / orchestrator:** deconflicts with the base branch and merges.
- **CI:** runs the full suite on the final merge candidate.

This keeps parallel workers fast and keeps one agent accountable for the merged state.

## 1. Implementer: targeted local tests only

Allowed, scoped to the change:

```bash
# Go
gofmt -l <changed-go-files>
go vet ./internal/<changed-package>/...
go test ./internal/<changed-package>/... -run '<focused tests>'

# Web
npx tsc --noEmit
npx vitest run <changed test files>

# Only if the card needs a database
createdb / docker run ... <throwaway-db>
KANBANOS_INTEGRATION=1 DATABASE_URL=<throwaway-url> \
  go test ./tests/integration -run '<focused test>' -count=1
dropdb <throwaway-db>
```

Forbidden locally:

```bash
go test ./...                 # full Go suite
go test ./tests/integration/... # full integration suite
npm test / npx vitest run     # full web suite
make visual-check             # full visual suite
make test                     # the repo's full gate
```

If the changed files span several packages, list those packages and test each one. If
the change is repo-wide (build system, shared header, migration runner), say so in the
PR and let CI be the full gate.

The implementer must report:

```text
Changed: <files>
Local checks:
  <command> -> <pass/fail + short output>
Focused integration: <command + throwaway DB name, or "not needed">
Full suite: not run locally by policy; CI is the gate.
```

## 2. Implementer: publish, do not merge

```bash
git push -u origin <branch>
gh pr create --base main --head <branch> \
  --title '<type>(<area>): <summary> (card #<n>)' \
  --body '<context, acceptance, targeted tests, risks>'
# record pr_url on the card if the card flow requires it
```

Do **not**:

- merge the PR,
- run `gh pr update-branch`,
- merge the base branch into your branch,
- resolve conflicts with the base branch,
- push to the base branch directly.

## 3. Merge owner: deconflict, then merge

```bash
gh pr list --state open --json number,headRefName,mergeable,mergeStateStatus,statusCheckRollup
```

For each PR in priority order:

1. If `BEHIND`: update from the base branch.
2. If `DIRTY`/`CONFLICTING`: check out the branch in a worktree, `git merge origin/<base>`,
   resolve conflicts, run the focused tests for the conflicted areas, push normally.
3. Check migration numbers against `origin/<base>` and renumber collisions.
4. Wait for the **full CI suite** on the final head.
5. Merge only when every required check is green:

```bash
gh pr checks <n> --watch
gh pr merge <n> --merge
```

Never `--force`. Never merge red. If `--admin` is rejected because required checks are
expected, update the branch and let CI run.

## 4. Target branch

- Default: `main`.
- Use `dev` (or whatever the repository uses) only when the user or repo says so.
- One target per change. Do not merge the same PR into both.

## 5. CI failure routing

If the full suite fails after deconflicting:

1. Read the failing job/test.
2. If it is caused by the card, send the exact failure to the owning implementer
   session (reuse it) or fix it in the PR branch.
3. If it is an unrelated flake, rerun the job once and record the evidence.
4. If it is a real main-branch failure, open a separate card; do not hide it in this PR.

## 6. Definition of done

```text
[ ] PR opened against the correct base
[ ] base branch merged into the PR branch if needed
[ ] conflicts resolved and focused tests re-run
[ ] migration numbers unique
[ ] FULL CI suite green on the final head
[ ] PR merged (merge commit recorded)
[ ] card updated with PR URL / merge commit
[ ] worktree, branch, temp DB, containers and processes cleaned up
```
