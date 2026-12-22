---
name: working-agreement
description: "Sets up and follows an owner's working agreement in any git repository: private, uncommitted REQUIREMENTS.md, PROGRESS.md and ANSWERS.md; frequent commits and pushes; one worktree and one file owner per implementer; an integration owner who reviews and merges; targeted local tests with the full suite in CI; release tags only on commits whose CI passed; findings written down; honest reports. Use when asked to apply the same working rules to another repo, track owner instructions, keep a private answers or progress log, write CLAUDE.md or AGENTS.md rules, coordinate several agents or worktrees, clean up stale worktrees, or run merges and releases for an owner."
---

# Working agreement

This skill is a set of working rules for an agent that works on someone else's
repository over many sessions, alone or with subagents. It makes three things true:

1. **Nothing the owner said is lost**, and every answer can be found again.
2. **No work is lost**, even if the machine goes down.
3. **"Done" means proven**, not assumed.

"The owner" is the person whose repository it is and who gives you instructions.
"The integration owner" is the one agent (or person) that merges and releases. If you
work alone, that is you.

## Which rule wins

1. What the owner says now.
2. The repository's own rules (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, branch protection).
3. This skill.

Never replace a repository's existing rule with one from here. If the repository merges
only through pull requests, do that, whatever the branch model below says. This skill
gives you no permissions: merging, releasing, deleting and publishing still need the
owner's authorization, given once for the kind of action or each time.

## The rules

| # | Rule | Details |
| --- | --- | --- |
| 1 | Record each owner instruction **before** starting on it, and track it until it is done | [workspace-files](references/workspace-files.md) |
| 2 | Put every answer to the owner in the chat **and** in `ANSWERS.md` | [workspace-files](references/workspace-files.md) |
| 3 | Log each merge and milestone in `PROGRESS.md` | [workspace-files](references/workspace-files.md) |
| 4 | Keep those three files out of git, and treat them as the only copy | [workspace-files](references/workspace-files.md) |
| 5 | Commit each logical step and push it at once, at least every 15 minutes. Never force-push | [git-and-worktrees](references/git-and-worktrees.md) |
| 6 | One worktree and branch per implementer. Two implementers never own the same file | [git-and-worktrees](references/git-and-worktrees.md) |
| 7 | Only the integration owner merges. Delete a worktree only when its work is pushed **and** merged | [git-and-worktrees](references/git-and-worktrees.md) |
| 8 | Test locally what you changed. The full suite runs in CI | [testing-and-releases](references/testing-and-releases.md) |
| 9 | Fix a failing or flaky test at its cause. Never skip it, retry it away or weaken it | [testing-and-releases](references/testing-and-releases.md) |
| 10 | Tag a release only on a commit whose own CI run passed | [testing-and-releases](references/testing-and-releases.md) |
| 11 | Give every subagent a full brief: these rules, its files, its checks, its report | [delegation](references/delegation.md) |
| 12 | Write down what you learn, with how you learned it. Deliberate differences are the owner's decisions | [findings-and-reports](references/findings-and-reports.md) |
| 13 | Report what happened, including failures, skipped steps and your own mistakes | [findings-and-reports](references/findings-and-reports.md) |
| 14 | Look before you delete, stop only what you started, and keep secrets and private details out of everything you publish | [safety](references/safety.md) |

Read a reference when you reach that part of the work, not all of them up front.

## Apply it to a repository

### 1. Look first

Read the repository's instruction files, recent history, branches, CI workflows and
release process. Find out:

- which branch is integrated into, and whether merges go through pull requests;
- what CI checks and when it runs;
- whether the repository is public;
- which of the rules above it already has, and which it contradicts.

### 2. Set up the private files

```bash
python3 <skill>/scripts/init_workspace.py --repo <repo>
```

It adds the three names to `.gitignore`, checks that git really ignores them, and only
then creates them in the main checkout. It never overwrites a file, and it stops if one
of them is already tracked. In a repository that is not the owner's, or where the names
should not show in `.gitignore`, add `--local-exclude`: the names then go to
`.git/info/exclude`, which is never committed.

If one of the files is already tracked, ask the owner. Removing it from the index does
not remove it from history, and in a public repository it has been published already.

### 3. Write the agreement down

Copy [templates/agreement.md](templates/agreement.md) into the repository's `AGENTS.md`
or `CLAUDE.md`, and replace every `<placeholder>`. Delete the parts that do not fit, and
keep the repository's own rules where the two differ. If both files exist, keep them in
step or let one point to the other.

This changes a file that others read. If the owner asked you to apply the rules to the
repository, go ahead. If they only asked you to work by them, propose the text instead.

### 4. Record that you did

Make the owner's request the first row of `REQUIREMENTS.md`, and the setup the first
entry of `PROGRESS.md`.

### Ask only what you cannot find out

The usual defaults: integrate into the branch the repository already uses, test what
changed, use semantic versions, release only when told to. Ask the owner about standing
permissions (may you merge and release without asking each time?) and about anything
that costs money or cannot be undone.

## The loop, once it is set up

1. Read `REQUIREMENTS.md`, `PROGRESS.md` and the repository's rules. After a break or a
   context reset, trust these files and `git log` over your memory.
2. Record the new instruction with its own ID.
3. Do the work on a branch, or brief implementers to do it.
4. Commit and push as you go.
5. Run the checks for what changed, and read the failures, not only the last lines.
6. Review, merge, push. Log it in `PROGRESS.md`.
7. Update the instruction's status, naming the commit or release that proves it.
8. Tell the owner in the chat, and record the answer in `ANSWERS.md`.

## Before you say "done"

- [ ] Every part of the instruction is done, or you say plainly which part is not.
- [ ] The checks ran on the final commit, and you read the result.
- [ ] Everything is committed and pushed.
- [ ] `REQUIREMENTS.md`, `PROGRESS.md` and `ANSWERS.md` are up to date.
- [ ] `python3 <skill>/scripts/init_workspace.py --repo <repo> --check` passes.
- [ ] Nothing you started is still running, unless you say so.
