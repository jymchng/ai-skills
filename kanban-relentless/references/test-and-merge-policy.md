# Test and merge policy

The split is deliberate:

- **Implementer:** proves the changed files work, locally.
- **Merge owner / orchestrator:** deconflicts with the base branch and merges.
- **CI:** runs the full suite on the final merge candidate.

This keeps parallel workers fast and keeps one agent accountable for the merged state.

## 1. Implementer: targeted local tests only

Take the commands from the project's own docs and CI files, and write them into the worker
prompt. Allowed, scoped to the change:

| Step | What to run | Examples |
| --- | --- | --- |
| Format, lint | the changed files | `gofmt -l <files>`, `ruff check <files>`, `npx eslint <files>`, `cargo fmt --check` |
| Build or typecheck | the changed part | `go vet ./<package>/...`, `mypy <files>`, `npx tsc --noEmit`, `cargo check -p <crate>` |
| Tests | only those of the change | `go test ./<package> -run '<tests>'`, `pytest <file>::<test>`, `npx vitest run <files>`, `cargo test -p <crate> <name>` |
| Integration, only if the card needs it | one focused test, against a throwaway database or service you create and remove | the project's own command, pointed at the throwaway one |

Forbidden locally: the whole suite in any form. That is the bare test command
(`go test ./...`, `pytest`, `npm test`, `cargo test`, `make test`), and all integration,
end-to-end or visual tests at once.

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
gh pr create --base <base> --head <branch> \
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
3. Check migrations and other numbered files against `origin/<base>` and renumber collisions.
4. Wait for the **full CI suite** on the final head.
5. Merge only when every required check is green:

```bash
gh pr checks <n> --watch
gh pr merge <n> --merge
```

Never `--force`. Never merge red. If `--admin` is rejected because required checks are
expected, update the branch and let CI run.

## 4. Target branch

- Default: the branch the project integrates into, usually `main`.
- Use `dev` (or whatever the repository uses) only when the user or repo says so.
- One target per change. Do not merge the same PR into both.

## 5. CI failure routing

If the full suite fails after deconflicting:

1. Read the failing job/test.
2. If it is caused by the card, send the exact failure to the owning implementer
   session (reuse it) or fix it in the PR branch.
3. If it is unrelated and does not fail every time, it is a flaky test: find the cause
   and fix it, in its own card and PR if it is not this card's. Do not re-run the job until
   it passes, skip the test or raise its limits to hide it.
4. If it is a real main-branch failure, open a separate card; do not hide it in this PR.

## 6. Definition of done

```text
[ ] PR opened against the correct base
[ ] base branch merged into the PR branch if needed
[ ] conflicts resolved and focused tests re-run
[ ] numbered files (migrations) unique
[ ] FULL CI suite green on the final head
[ ] PR merged (merge commit recorded)
[ ] card updated with PR URL / merge commit
[ ] worktree, branch, temp DB, containers and processes cleaned up
```
