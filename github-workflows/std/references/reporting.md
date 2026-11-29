# Reporting

The user reads the report, not your working notes. It must stand alone: someone
who did not see the conversation should understand what was done and what is
waiting for them.

## 1. Discovery report

Use `templates/discovery-report.md`. Required content:

- The original intent, verbatim and as you interpreted it.
- Mode, and the areas investigated and not investigated.
- Findings, graded.
- Gaps, each with its ID.
- Proposals, grouped by functional area, each with its issue number and URL,
  priority, size and dependencies.
- Existing issues and pull requests you found and did not duplicate.
- Candidates dropped, and why.
- The recommended implementation order.
- Unresolved questions.
- What was not verified.

End with the hand-over, stated plainly:

> These issues await your review. Label each one `should-implement`,
> `should-NOT-implement` or `question` on GitHub. Nothing will be implemented
> until you tell me to proceed.

Then stop. Do not begin implementing, and do not ask "shall I start?" in a way
that invites an approval outside GitHub.

## 2. Execution summary (before implementation)

Use `templates/execution-summary.md`: every relevant issue in its bucket, the
planned order, and anything needing the user's attention (undecided, conflicting,
dependencies on unapproved issues, missing decision labels).

## 3. Implementation report (after execution)

Use `templates/implementation-report.md`. Required content:

- When the labels were fetched.
- A table with **every** issue that was relevant at classification, and its
  outcome:

| Outcome | Meaning |
|---|---|
| Completed | Criteria verified and the issue is closed |
| Implemented, awaiting merge | Criteria verified; pull request open with `Closes #N`; issue still open |
| Blocked | With the blocker and where partial work is |
| Stopped | The decision changed during the run |
| Rejected and closed | `should-NOT-implement` |
| Questions posted / awaiting reply | `question` |
| Untouched: undecided | No decision label |
| Untouched: conflicting | More than one decision label |
| Untouched: already closed | |

- For each implemented issue: pull request, tests run with actual results, and
  the acceptance-criteria table.
- Pre-existing or flaky failures observed.
- What the user needs to do next (merge, answer, label, fix conflicting labels).

The count of rows must equal the count of issues classified. If they differ, an
issue was dropped: find it before sending the report.

## 4. Rules for every report

- State facts with their grade. Do not upgrade "implemented" to "verified".
- Report failures and skipped steps as plainly as successes.
- Give numbers and links, not adjectives.
- Never include a token, a secret, or unredacted personal data.
- Lead with what the reader must decide or do.
