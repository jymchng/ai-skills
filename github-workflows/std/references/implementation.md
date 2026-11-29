# Implementing approved issues

The goal is the whole approved backlog: every issue in the `implement` bucket
ends as completed, blocked or stopped, and none is silently skipped.

## 1. Plan the backlog

From the classification, for the `implement` bucket only:

1. Read each issue's Dependencies section. Build the order: an issue comes after
   everything it depends on.
2. An approved issue that depends on an issue that is not approved cannot start.
   Mark it blocked (section 6). If you believe the dependency is not real, say
   so in the blocker comment and let the user decide; do not do the unapproved
   issue's work inside the approved one.
3. An approved issue that depends on another approved issue whose pull request
   is not merged yet: branch from that issue's branch, open its pull request
   against that branch (or against the default branch with the dependency named
   in the body, if the repository does not allow stacked pull requests), and
   say so in both. If you cannot build on unmerged work, report it as blocked,
   awaiting the merge.
4. Group by functional area and note which issues touch the same files.
5. Within what dependencies allow: higher priority first, then smaller first.

Dependency order beats issue-number order.

## 2. Per issue

1. **Gate.** Re-fetch the issue and confirm it is open and exactly
   `should-implement` (`approval-workflow.md`, section 7). If not, do not start.
2. **Read everything.** The full body and every comment, including answers to
   earlier questions; linked issues and pull requests. The latest comment from
   the user outranks the original body where they differ.
3. **Look at the repository as it is now.** Pull the default branch. Earlier
   issues in this run, or other people, may have changed the code since
   discovery. Re-check the evidence the issue cites; if the gap is already gone,
   stop and go to section 7.
4. **Plan.** Which files change, which tests are added, what could regress.
   Follow the conventions the repository already uses.
5. **Branch.** One branch per issue, from the current default branch, named for
   the issue (`github-operations.md`, section 4). Follow the repository's own
   rule if it has one (for example a separate worktree per change).
6. **Implement.** The smallest change that meets the acceptance criteria.
7. **Test.** Write or update tests, then run them (`testing-and-verification.md`).
8. **Verify** every acceptance criterion, one by one, with evidence.
9. **Review** your own diff for regressions, leftover debugging, unrelated
   changes, and missing documentation or changelog entries.
10. **Commit** with a message in the repository's style that references the
    issue.
11. **Gate again**, then open a pull request whose body contains `Closes #N`,
    the summary, the tests run and the criteria check.
12. **Read CI** for the pull request's head commit. Fix what your change broke.
13. **Update the issue** with `templates/completion-comment.md`, once the tests
    and CI results it reports are real.
14. **Let it close** as section 5 says: normally the pull request closes it on
    merge. Close by hand only in the cases listed there.

## 3. Quality rules

Respect the repository's architecture, coding standards, public API
compatibility, versioning policy, test conventions, documentation requirements,
changelog convention and CI requirements.

- Do not add a dependency if the standard library or an existing dependency
  does the job. If you must, say why in the pull request.
- Do not refactor unrelated code in the same change.
- Do not weaken a check, skip a hook or lower a threshold to get a change
  through.
- Do not implement beyond the issue. An improvement you notice on the way is a
  new proposal for the next discovery run, not part of this change.
- If the issue's proposed direction turns out to be wrong, say so on the issue
  and stop for a decision; do not quietly build something else.

## 4. Working in parallel

Parallelise only issues that are independent.

Before delegating, for each pair of issues you intend to run together:

- no dependency between them, in either direction;
- no file both will modify (compare the planned file lists; shared lock files,
  changelogs and generated files count);
- separate working copies (one branch and one worktree or clone each). Two
  agents editing one directory lose each other's changes.

Give each implementing agent:

1. The issue number and its full text.
2. This file and `testing-and-verification.md`.
3. Its boundary: the files it may change, and what it must not touch.
4. The instruction to gate before starting.
5. The required report: files changed, tests run with their actual output,
   each acceptance criterion with its evidence, anything unfinished.

You remain responsible. When an agent reports back:

- read its diff yourself;
- re-run its tests yourself, or confirm from CI;
- check each acceptance criterion yourself before the issue is closed;
- integrate one at a time, re-running the suite after each merge of work into a
  shared branch.

An agent's statement that tests passed is not evidence until you have seen the
output.

## 5. Completing an issue

An issue is complete only when all of these hold:

- [ ] The implementation is finished: no placeholder, no "follow-up" needed to
      meet a criterion.
- [ ] Every acceptance criterion is verified, each with evidence.
- [ ] The relevant tests were run and passed, and the output is recorded.
- [ ] Documentation and changelog are updated where the repository requires.
- [ ] The diff was reviewed.
- [ ] The issue links the commit or pull request.

Then:

| Situation | How the issue closes |
|---|---|
| The work is in a pull request and you may merge | Put `Closes #N` in the pull-request body and merge when CI is green. The issue closes on merge: report it as "completed" |
| The work is in a pull request and you may not merge | `Closes #N` in the body. Leave the issue open and report it as "implemented, awaiting merge". Do not close it by hand |
| The work was committed directly, where the repository allows that | Close the issue explicitly with the completion comment |

Post the completion comment in every case: summary of changes, commit or pull
request, tests executed and their results, and the acceptance-criteria check.

Never close an issue with incomplete work. If some criteria are met and others
are not, it is not complete: say which, and leave it open.

## 6. Blocked issues

Causes: missing requirements, an external dependency, no access, a conflicting
architectural decision, failing tests that predate your change, an incompatible
dependency, or complexity far beyond the estimate.

1. Stop work on that issue.
2. Establish the blocker with evidence: the error, the command, the version, the
   conflicting issue or decision.
3. Comment on the issue with `templates/blocker-comment.md`: what blocks it, the
   evidence, what was completed, where that work is, and what would unblock it.
4. Preserve completed work on its branch. Do not merge partial work unless it is
   independently correct and the repository's rules allow it.
5. Leave the issue open and labelled as the user left it. Do not relabel it.
6. Continue with every approved issue that does not depend on the blocked one.

One blocked issue stops only itself and its dependents.

## 7. Already implemented

If an approved issue's gap no longer exists:

1. Verify each acceptance criterion against the current code, with evidence.
2. If all hold, comment with what you found (the commit or pull request that did
   it, if you can identify it) and close as completed.
3. If only some hold, implement the rest as normal.

## 8. Quality gate for the whole run

- [ ] Every issue that was in `implement` at classification is accounted for as
      completed, awaiting merge, blocked or stopped (decision changed).
- [ ] No issue outside `implement` was changed in code.
- [ ] Every claim of a passing test has output behind it.
