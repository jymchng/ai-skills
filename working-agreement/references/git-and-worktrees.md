# Git and worktrees

## Commit and push often

- Commit each logical step, unfinished work included, and push right after. At least
  every 15 minutes. Work that is only on one machine is not safe yet.
- The first push of a branch is `git push -u origin HEAD`.
- Never force-push, and never rewrite a branch that others can see. To bring a branch up
  to date, merge the base branch into it.
- Do not commit generated output, secrets or the private workspace files. Look at
  `git status` before `git add -A`.
- Say in the commit message why, not only what.
- This rule needs a remote you may push to. If there is none, commit just as often and
  tell the owner that the work exists on this machine only.

## Branches

Use the model the repository has. If it has none and the owner wants one, this works for
a repository with an integration owner:

| Branch | Role | Who moves it |
| --- | --- | --- |
| `<type>/<topic>`, one per implementer | the work | its implementer |
| `dev` | integration; each merge is pushed at once | the integration owner |
| `main` | what is checked by CI and released; only moves forward to `dev` | the integration owner |

Where merges go through pull requests, the integration owner opens or reviews the pull
request and merges it when its checks pass.

## Parallel work

- One worktree and one branch per implementer.
- Write down who owns which files **before** the work starts. If two tasks need the same
  file, give both to one implementer or do them one after the other.
- The stash is shared by all worktrees of a clone. Make a work-in-progress commit instead
  of using `git stash`.

## Merging

The integration owner, for each branch:

1. reads the diff, above all what touches security, data and public interfaces;
2. checks that findings are recorded and that nothing private is in the diff;
3. merges without squashing away the history, unless the repository squashes;
4. builds, and runs the tests of what the merge changed, including cheap checks that
   cover the whole repository (generated copies in step, documented settings, naming
   rules): a merge breaks those without touching their files;
5. pushes at once and logs it in `PROGRESS.md`.

## Deleting a worktree

Only when **all** of these hold:

- no agent and no process is working in it;
- it has no uncommitted or untracked file;
- its branch has no unpushed commit;
- every commit of its branch is in the **remote** integration branch;
- what was learned in it is recorded.

```bash
python3 <skill>/scripts/check_worktree.py <worktree> --into origin/<branch>
```

checks what a script can check and deletes nothing. It fetches first. Then:

```bash
git worktree remove <worktree>      # refuses when files would be lost; do not add --force
git branch -d <branch>              # refuses when not merged; do not use -D
```

If the work was squash-merged, its commits are not in the integration branch, and the
script says so. Then compare the content yourself, and ask before you delete anything
you did not create.

A worktree whose work was dropped still has to be pushed, and the reason recorded, before
it goes.
