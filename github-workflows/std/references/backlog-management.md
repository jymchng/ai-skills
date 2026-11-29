# Backlog review and later runs

This workflow is meant to be run again. A later run must build on the earlier
ones and must not recreate their issues.

## 1. Start from what exists

```bash
gh issue list --state all --label emhancements --limit 500 \
  --json number,title,state,labels,updatedAt,closedAt,url
```

The discovery label is what identifies this workflow's issues across runs, which
is why every issue must carry it. Also read the previous discovery and
implementation reports if they are available.

## 2. Review each open issue

For every open discovery issue, check the code as it is now and put the issue in
one of these states:

| Finding | Action |
|---|---|
| Still valid, evidence still accurate | Leave it |
| Still valid, but paths or line numbers moved | Update the Evidence section; comment that it was refreshed and at which commit |
| Already implemented | Verify the acceptance criteria with evidence; comment; close as completed. Do this even without a decision label: nothing is being implemented |
| Partly implemented | Comment with what is done. If the issue is not `should-implement`, edit the body and criteria to the remainder. If it is, leave the body alone: the comment records what remains |
| Duplicate of another issue | Comment on both with the link; close the newer or weaker one as duplicate, keeping the one with the decision label if only one has it |
| Obsolete (the component was removed, or the goal changed) | Comment with the evidence. Close it only if it has no decision label or is `should-NOT-implement`. If it is `should-implement` or `question`, do not close it on your own judgement: report it and ask |
| Scope has changed | If the issue is not `should-implement`: update the acceptance criteria and say what changed and why. If it is `should-implement`: do not edit it. The user approved that text. Comment with the proposed new scope, flag it in the report, and do not implement the issue until the user confirms |
| Priority should change | Update the Priority section with the reason |
| Regressed (closed as done, gap is back) | Open a new issue linking the old one, with the evidence |

Never change a decision label during a review. You may close an approved issue
only when its acceptance criteria are verifiably met. Refreshing evidence (paths,
line numbers, the commit) is always allowed; changing what would be built is
not, once an issue is approved.

This review is the one place where an undecided or `question` issue may be
closed without a decision label, and only for the two factual reasons above:
it is verifiably done, or it duplicates another issue. Everything else waits
for the user.

Editing an issue body: keep the original meaning recoverable. Add a dated line
at the end ("Updated 2026-03-04: evidence refreshed at `abc1234`") so a reader
knows the text changed after it was approved or rejected.

## 3. Look for what is new

Run discovery again, scoped to what changed since the last run:

```bash
git log --oneline <commit-of-last-run>..HEAD
git diff --stat <commit-of-last-run>..HEAD
```

Look for gaps introduced by recent changes, regressions, and improvements that a
new architecture now makes possible. Every new proposal goes through duplicate
detection (`github-issues.md`, section 1) against the whole issue history,
including issues this workflow closed.

Do not re-propose a rejected idea. A closed issue carrying
`should-NOT-implement` stays rejected unless the evidence has materially
changed.

## 4. Traceability

Every piece of work must be traceable in both directions along this chain:

user intent → investigation → evidence → gap → enhancement → GitHub issue →
approval → implementation → verification

| Link | Where it is recorded |
|---|---|
| Intent → investigation | Discovery report: the intent table and the areas |
| Investigation → evidence → gap | Discovery report: findings with grades; gap IDs |
| Gap → enhancement | Proposal lists its `G` IDs |
| Enhancement → issue | Report maps each `E` ID to an issue number; the issue's Context states the intent |
| Issue → approval | The decision label on the issue (GitHub records who applied it and when) |
| Approval → implementation | Pull request body: `Closes #N` |
| Implementation → verification | Completion comment: tests and the acceptance-criteria table |

If a link is missing, repair it before continuing: an issue without evidence
gets evidence or is flagged; a pull request without an issue reference gets one.

## 5. Continuous improvement mode

One cycle:

1. Backlog review (section 2).
2. Discovery of what is new (section 3).
3. Report, and stop for the user's labels.
4. When told to proceed, approval execution.

Do not loop on your own from step 4 back to step 1. Each cycle begins with the
user's instruction, because each cycle creates decisions for the user to make.

## 6. Quality gate

- [ ] Every open discovery issue was checked against current code.
- [ ] No new issue duplicates an existing or previously rejected one.
- [ ] No decision label was added, removed or changed by you.
- [ ] Every body edit is dated and explained in a comment.
