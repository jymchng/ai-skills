# Testing and verification

Testing is not optional, and a result you did not observe is not a result.

## 1. Choose the tests

Start from the issue's Testing Requirements, then add what the change needs.

| Kind | Use when |
|---|---|
| Unit | Any change to logic. Cover the new behaviour and its failure paths |
| Integration | The change crosses a component boundary, a database, a process or the network |
| End-to-end | A user-visible flow changed |
| Regression | You fixed a defect: a test that fails before the fix and passes after |
| Performance | The issue claims or risks a performance change. Measure before and after, same machine, same inputs |
| Security | The change touches input handling, authentication, permissions, secrets or sandboxing |

Write the failure-path test, not only the happy path. For a fix, confirm the new
test fails without your change (revert it locally, or run it on the base
commit).

## 2. Find out how the repository runs its tests

Read the contribution guide, CI workflows, and task runner (`Makefile`,
`noxfile.py`, `package.json`, `tox.ini`, `justfile`). Use the project's own
commands so your results mean what CI means.

## 3. Run, in this order

1. The new and changed tests alone.
2. The suites for the components you touched.
3. The repository's standard pre-merge checks: lint, format, type check, the
   full unit suite, and whatever else the contribution guide requires.
4. After pushing, the pull request's CI. Read the job results, not only the
   overall tick; a job that was skipped did not pass.

If the full suite is too slow to run locally, run what covers your change, say
exactly what you ran and what you left to CI, and then read CI.

## 4. Record what actually happened

For every command: the command, the exit status, and the summary line of its
output (for example `214 passed, 3 skipped in 41.2s`). Keep the output until the
report is written.

| You may write | Only if |
|---|---|
| "Tests passed" | You ran them and saw them pass, and you name the command |
| "CI passed" | You read the checks for the commit that is the head of the branch |
| "Not run" | Always acceptable, with the reason |

Never write that something passed because it should have, because a subagent
said so without output, or because an earlier commit passed.

## 5. When a test fails

1. Read the failure.
2. Decide whether your change caused it: does it fail on the base commit too?
   Run it there, or check recent CI on the default branch.
3. If your change caused it: fix the change, not the test, unless the test
   encoded the old behaviour the issue deliberately replaces (then update it and
   say so).
4. Re-run the failing test, then the surrounding suite.
5. If it predates your change: do not fix it inside this issue. Record it with
   evidence (the command, the output, the base commit where it also fails),
   report it, and propose it in the next discovery run. If it prevents you from
   verifying your own change, the issue is blocked.
6. If it fails intermittently: re-run it alone. Report it as flaky, with both
   results. Do not call a flaky failure a pass without saying it was re-run.

Never delete, skip or weaken a test to make a run pass.

## 6. Verify the acceptance criteria

For each criterion in the issue, one row:

| Criterion | Met? | Evidence |
|---|---|---|
| (copied from the issue) | yes / no / not verifiable | The test that demonstrates it, the command and output, or the `path:line` |

- "Yes" needs evidence a reader can check.
- "Not verifiable" (for example it needs production data) is not "yes". The
  issue is not complete; say what would be needed.
- All rows must be "yes" before the issue is treated as complete.

This table goes into the completion comment and the pull request.

## 7. Regression review

Before finishing an issue:

- Read the whole diff once as a reviewer.
- Search for other callers of anything whose behaviour or signature changed.
- Check public API, configuration keys and file formats for unintended changes.
- Confirm no unrelated file changed.

## 8. Quality gate

- [ ] New behaviour has a test that fails without the change.
- [ ] Every reported result has a command and observed output.
- [ ] Failures are classified as caused by the change, pre-existing or flaky.
- [ ] Every acceptance criterion has a row with evidence.
