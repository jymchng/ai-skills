---
name: std
description: Evidence-driven GitHub project investigation, enhancement discovery, human approval, implementation, verification, and continuous improvement. Use when translating user intent into actionable GitHub issues and managing their complete lifecycle.
---

# GitHub Workflow Standard

A workflow for improving a GitHub project in two separated halves, with a human
decision between them:

1. **Discovery.** Understand what the user wants, investigate the repository,
   find evidence-backed gaps, and publish each proposed enhancement as a GitHub
   issue. Then stop.
2. **Execution.** Only when the user says to proceed: read the decision the user
   recorded on each issue as a label, then implement, close, or ask, exactly as
   the label says.

The label on GitHub is the only source of approval. An issue existing is not
approval. A comment is not approval. Your memory of an earlier label is not
approval.

## The labels

| Label | Who applies it | Meaning | What you do |
|---|---|---|---|
| `emhancements` | You, at issue creation | "This issue came from discovery." Not a decision. | Nothing further |
| `should-implement` | The user | Approved | Implement and verify; the issue closes when the work lands |
| `should-NOT-implement` | The user | Rejected | Close with a comment. Never implement |
| `question` | The user | Needs clarification | Post specific questions. Never implement or close |
| none of the three | | Undecided | Do not implement, close or comment during execution. Report it |
| more than one of the three | | Conflicting | Same, and ask the user to remove one. It does not stop the other issues |

`emhancements` is spelled this way on purpose; it is the configured discovery
label. Use a different one only if the repository already has its own canonical
label for this purpose (see `references/github-issues.md`); wherever these files
write `emhancements` in a command, use the label the repository actually uses.
You never apply or remove a decision label yourself.

The only time you close an issue that is not approved or rejected is in Backlog
Review, when it is verifiably already done or a duplicate
(`references/backlog-management.md`).

## Choose the mode

Infer the mode from the request. If two modes fit and they would lead to
different actions, ask one short question.

| Mode | The user says something like | You do | Read |
|---|---|---|---|
| Discovery | "I want X", "add support for Y", "look into Z" | Steps 1 to 6 below | `references/discovery.md` |
| Audit | "review the whole repository", "what should we improve" | Discovery across every area | `references/discovery.md`, `references/investigation.md` |
| Focused | "look at the auth module" | Discovery limited to one subsystem | `references/discovery.md` |
| Backlog Review | "review the open enhancement issues" | Re-check existing issues; create nothing new unless a gap is new | `references/backlog-management.md` |
| Approval Execution | "proceed", "implement the approved ones", "process the issues" | Steps 7 to 12 below | `references/approval-workflow.md` |
| Continuous Improvement | "keep improving this", a repeat run | Backlog Review, then Discovery for what changed | `references/backlog-management.md` |

Discovery, Audit and Focused never implement anything. Approval Execution never
invents new work.

## Before anything: connect to GitHub

Follow `references/github-operations.md` to identify the repository and confirm
access. If authentication is missing, say so and stop; do not guess at the
repository's state. Never print a token.

## Discovery (steps 1 to 6)

1. **Understand intent.** Break the request into objectives, requirements,
   constraints and areas to investigate. Do not start building.
   → `references/discovery.md`
2. **Investigate.** Cover the checklist for each area in scope; delegate
   independent areas to subagents when the repository is large.
   → `references/investigation.md`
3. **Analyse gaps.** For each objective, compare expected with actual, with
   evidence. Mark every statement as verified, inferred, hypothesis or
   recommendation. → `references/gap-analysis.md`
4. **Propose enhancements.** One proposal per independent improvement. Drop any
   that lack evidence or value. → `references/enhancement-proposals.md`
5. **Create issues.** Search for duplicates first. One issue per proposal, from
   `templates/enhancement-issue.md`, labelled `emhancements`.
   → `references/github-issues.md`
6. **Report and stop.** Fill `templates/discovery-report.md`. Tell the user the
   issues await their labels. Do not implement. → `references/reporting.md`

## Execution (steps 7 to 12)

Run these only after the user explicitly tells you to proceed.

7. **Fetch and classify.** Get the current state of every relevant issue from
   GitHub and classify it by label. Use `scripts/classify_issues.py` when Python
   is available; it applies the table above exactly.
   → `references/approval-workflow.md`
8. **Show the execution summary** (`templates/execution-summary.md`) before any
   substantial work.
9. **Close rejected issues.** → `references/approval-workflow.md`
10. **Ask on `question` issues.** → `references/question-handling.md`
11. **Implement every approved issue**, in dependency order. Re-fetch the
    issue's labels immediately before starting it, and again before closing it.
    → `references/implementation.md`, `references/testing-and-verification.md`
12. **Verify and report.** Account for every approved issue: completed, blocked
    or stopped. Fill `templates/implementation-report.md`.
    → `references/reporting.md`

## Rules that override everything else

1. Never fabricate evidence. Cite a file, a line, a command and its output, or
   say it is not verified.
2. Never say a test passed unless you ran it and saw it pass.
3. Never create an issue without searching for an existing one first.
4. Never implement an issue that does not carry `should-implement`, alone among
   the decision labels, at the moment you start it.
5. Never implement an issue labelled `should-NOT-implement` or `question`.
6. Never close an approved issue whose acceptance criteria are not all verified.
7. Never act on a label you read earlier. Re-fetch before starting an issue,
   whenever you resume it after a pause, before each push, and before closing.
8. Never treat a comment as approval. An answered question still needs
   `should-implement`.
9. Never apply or remove a decision label, and never create a label the
   workflow does not need.
10. Never delete an issue or edit away its history.
11. When one issue is blocked, record the blocker on the issue and continue with
    the independent ones.
12. Follow the target repository's own contribution rules (branching, commits,
    reviews, merging). Where they are stricter than this skill, they win.
13. Implement the text that was approved. Never change the scope or acceptance
    criteria of an issue labelled `should-implement`, and never fold an
    unapproved issue's work into an approved change.

## Files

| File | Use it when |
|---|---|
| `references/github-operations.md` | Running any GitHub command; checking authentication |
| `references/discovery.md` | Analysing intent and scoping an investigation |
| `references/investigation.md` | Investigating; delegating to subagents |
| `references/gap-analysis.md` | Recording gaps and grading evidence |
| `references/enhancement-proposals.md` | Turning gaps into proposals; deciding priority |
| `references/github-issues.md` | Searching for duplicates; creating issues; labels |
| `references/approval-workflow.md` | Classifying issues; closing rejected ones; changed decisions |
| `references/question-handling.md` | Writing clarification comments |
| `references/implementation.md` | Implementing approved issues; parallel work; blockers |
| `references/testing-and-verification.md` | Choosing and running tests; verifying acceptance criteria |
| `references/backlog-management.md` | Later runs; stale, duplicate or already-done issues |
| `references/reporting.md` | Writing the discovery and execution reports |
| `templates/` | The issue body, the comments and the three reports |
| `scripts/classify_issues.py` | Classifying issues by label, deterministically |
| `tests/` | The scenarios this skill is checked against |
