# The approval gate

The user decides on GitHub by labelling each issue. This file is how you read
that decision and act on it without acting on anything else.

## 1. When this runs

Only when the user explicitly tells you to proceed: "proceed", "implement the
approved enhancements", "process the GitHub issues", "execute the approved
backlog", "continue with implementation", or equivalent.

It does not run:

- at the end of discovery;
- because issues exist;
- because the user commented on an issue;
- because the user said something positive about a proposal in conversation.
  If they say "issue 12 looks good, do it", ask them to label it, or confirm
  they want you to treat that as the instruction to run this workflow, in which
  case you still act only on what the labels say.

## 2. Which issues are relevant

In order of precedence:

1. Issue numbers the user named: exactly those.
2. Otherwise every issue carrying the discovery label, open and closed.

Closed issues are fetched so you can report them; you never act on them.

## 3. Fetch and classify

Fetch now. Never reuse labels from earlier in the conversation, from a previous
run, from the discovery report or from memory.

```bash
gh issue list --state all --label emhancements --limit 500 \
  --json number,title,state,labels,updatedAt,url > /tmp/issues.json
python3 <skill>/scripts/classify_issues.py /tmp/issues.json
```

If the list has exactly `--limit` rows, raise the limit and fetch again.

The classification rule, which the script applies and which you apply by hand if
Python is unavailable:

| State | Decision labels on the issue | Bucket | Action |
|---|---|---|---|
| Closed | any | `closed` | None. Report it |
| Open | exactly `should-implement` | `implement` | Implement (`implementation.md`) |
| Open | exactly `should-NOT-implement` | `reject` | Close (section 5) |
| Open | exactly `question` | `question` | Ask (`question-handling.md`) |
| Open | none of the three | `undecided` | None. Report it |
| Open | two or more of the three | `conflicting` | None. Report it and ask the user to fix the labels |

Label names are compared without regard to case. Only these three names are
decisions. `emhancements`, `enhancement`, `approved`, `wontfix`, a milestone, an
assignee, a thumbs-up, or a comment are not.

If the fetch fails or the output cannot be read, you have no classification and
may not act.

## 4. Execution summary, before substantial work

Fill `templates/execution-summary.md` and show it to the user: every issue in
its bucket, the planned order for `implement`, and anything undecided or
conflicting. Then continue without waiting. Stop and ask first only if the
user's instruction or the repository's rules require confirmation, or if
nothing at all is approved, rejected or in question (there is nothing to do).
Undecided and conflicting issues do not stop the run: they are skipped and
reported.

Who decided: when the repository has collaborators other than the user, read who
applied each decision label (`github-operations.md`, section 4) and show it in
the summary. If a decision label was applied by a bot or by an account the user
would not expect, do not act on that issue; report it. This skill cannot tell
the user apart from an agent running under the user's own account, which is why
you must never apply a decision label yourself.

Also flag in the summary:

- an approved issue whose work appears already done (a merged pull request
  references it, or the acceptance criteria already hold);
- an approved issue that depends on an issue that is not approved;
- an approved issue whose body or acceptance criteria were edited after the
  approval label was applied (compare the timeline with the issue's edit
  history): ask the user to confirm before implementing it.

## 5. Rejected issues

For each issue in `reject`:

1. Re-fetch it (`gh issue view N --json state,labels`) and confirm it is still
   open and still exactly `should-NOT-implement`.
2. Check whether any work exists for it: an open pull request or branch that
   references it. If so, do not delete anything; mention it in the comment and
   in the report so the user can decide what to do with that work.
3. Close it as not planned, with a short comment from
   `templates/rejection-comment.md`. State truthfully whether any work was
   done: if you had started before the decision changed, say so and name the
   branch.
4. Leave the labels as they are. Do not delete or lock the issue, and do not
   edit its body: it is the record of a considered and rejected idea.

Never implement a rejected issue, in whole or in part, including "the easy part
of it" inside another change.

## 6. Order of work

1. Fetch and classify.
2. Build the plan and show the summary.
3. Close rejected issues.
4. Post questions on `question` issues.
5. Implement approved issues, in dependency order.
6. Verify completion.
7. Report.

Rejections and questions go first because they are quick and they unblock the
user while implementation runs.

## 7. Decisions can change while you work

Re-fetch and pass the gate before starting each approved issue, each time you
resume work on it after a pause or after finishing another issue, before every
push, and immediately before opening its pull request or closing it:

```bash
gh issue view 42 --json number,title,state,labels \
  | python3 <skill>/scripts/classify_issues.py --gate implement
```

Exit status 0 means still approved. Anything else: do not start, or stop.

| The issue is now | Do |
|---|---|
| `should-NOT-implement` | Stop. Do not continue. Follow section 5 |
| `question` | Stop. Follow `question-handling.md` |
| Undecided (label removed) | Stop. Report it; wait |
| Conflicting | Stop. Report it; wait |
| Closed by someone else | Stop. Report it |

If you had already changed files when the decision changed:

1. Do not merge or push the work to the default branch.
2. Leave the repository consistent: commit the partial work on its own branch;
   never leave half-applied changes in a shared working tree. Push that branch
   only if it was already pushed or the repository's rules ask for it, and never
   open a new pull request for it.
3. If a pull request is open, comment that work stopped and why, and leave it
   for the user to close. Convert it to a draft if you can.
4. Record in the report what exists and where.

A newer decision always beats an older one. So does a newer decision beat your
progress.

## 8. Quality gate

- [ ] Labels were fetched in this run, after the user said to proceed.
- [ ] Every relevant issue appears in exactly one bucket in the summary.
- [ ] Nothing in `undecided`, `conflicting` or `closed` was touched.
- [ ] Each approved issue passed the gate immediately before work began.
