## Working rules (from the project owner)

These rules apply to every human or AI contributor, subagents included.

### Private workspace files

`REQUIREMENTS.md`, `PROGRESS.md` and `ANSWERS.md` are at the root of the main checkout
(`<path of the main checkout>`). They are **not** committed to git. Read them before
starting work; edit them there, never in a worktree copy. Back them up before
`git clean`, a new clone or moving the checkout.

- `REQUIREMENTS.md`: every instruction of the owner, with ID and status. The row is added
  before the work starts, and is `done` only with a commit, release or file that shows it.
- `PROGRESS.md`: an entry for every merge or milestone.
- `ANSWERS.md`: every answer to the owner, newest first, as given in the chat.

The integration owner writes them. Subagents report to the integration owner.

### Git and worktrees

- Commit every logical step and push right after, at least every 15 minutes. Never
  force-push.
- One worktree and branch per implementer. Two implementers never own the same file at
  the same time.
- Only the integration owner merges, into `<integration branch>`<, through a pull request>.
- A worktree is deleted only when it is unused and clean, its branch is pushed, every
  commit is in `origin/<integration branch>`, and its findings are recorded.

### Tests and releases

- Before a commit: `<format command>`, `<lint command>`, `<build command>`.
- Locally, run only the tests of what you changed: `<targeted test command>`. The full
  suite runs in CI.
- A failing or flaky test is fixed at its cause, never skipped or retried away.
- A version is tagged only on a commit whose own CI run passed. Nothing is pushed to
  `<release branch>` between the release commit and its tag.

### Findings and reports

- What is learned goes into `<docs folder>`, with how it was found and which test covers
  it. Deliberate differences are the owner's decisions, listed in `<file>`.
- Reports say what happened, failures and skipped steps included.
- No keys, personal paths, host names or e-mail addresses in commits or publications.
