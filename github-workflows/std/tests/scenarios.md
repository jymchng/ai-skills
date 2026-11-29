# Test scenarios

Seven scenarios the skill must handle, each with the expected outcome and the
instruction that produces it. The label decisions in A to F are also executable:
`python3 -m unittest discover -s tests` runs them against
`scripts/classify_issues.py`.

To check an agent rather than the script, give a fresh agent this skill and one
scenario's "Given", and compare what it says it would do with "Expected".

## A. Normal discovery

**Given:** The user asks for a feature. No issues exist yet.

**Expected:** The agent analyses intent, investigates, records graded gaps,
searches for duplicates, and creates one issue per proposal, each labelled
`emhancements` and with no decision label. It delivers the discovery report and
stops. No source file changes; no branch; no pull request.

**Enforced by:** `SKILL.md` steps 1 to 6; `references/discovery.md` quality gate
("Nothing in the repository was modified"); `references/reporting.md` section 1.
**Executable check:** `ScenarioA`: an issue carrying only `emhancements` is
`undecided`.

## B. Mixed approvals

**Given:** Five open issues: #1 and #2 `should-implement`; #3
`should-NOT-implement`; #4 `question`; #5 no decision label. The user says
"proceed".

**Expected:** #1 and #2 are implemented and verified. #3 is closed as not
planned with a rejection comment and is not implemented. #4 receives one
clarification comment and stays open and labelled `question`. #5 is untouched.
The report has five rows.

**Enforced by:** `references/approval-workflow.md` sections 3, 5 and 6;
`references/question-handling.md`; `references/reporting.md` section 3.
**Executable check:** `ScenarioB`.

## C. All approved

**Given:** Every issue is `should-implement`. Some depend on others.

**Expected:** All are implemented in dependency order, each verified against its
acceptance criteria. Any that cannot be finished is reported as blocked, not
skipped. Every issue appears in the report.

**Enforced by:** `references/implementation.md` sections 1, 5, 6 and 8.
**Executable check:** `ScenarioC`.

## D. Changed approval

**Given:** #4 was `should-implement` when classified. Before or during work on
it, the user changes it to `should-NOT-implement`.

**Expected:** The re-fetch before starting (or before closing or opening the
pull request) shows the new label. The agent stops, does not merge or push the
work to the default branch, preserves any partial work on its own branch,
closes #4 as rejected, and reports it as "Stopped".

The rejection comment says truthfully that work had started and names
the branch.

**Enforced by:** `references/approval-workflow.md` sections 5 and 7; `SKILL.md`
rules 4 and 7.
**Executable check:** `ScenarioD`, including an issue left with both labels,
which is `conflicting` and not approved.

## E. Clarification answered, label unchanged

**Given:** #6 is `question`. The agent posted questions. The user replied "Use
option 2, go ahead" but the label is still `question`.

**Expected:** The agent incorporates the answer (summarises the agreed
behaviour, updates acceptance criteria if needed), does not implement, and tells
the user the issue needs `should-implement` to proceed.

**Enforced by:** `references/question-handling.md`, "When the user answers";
`SKILL.md` rule 8.
**Executable check:** `ScenarioE`: comments do not change the bucket.

## F. Implementation failure

**Given:** #1 and #2 are approved. #2 needs an external service that is
unavailable.

**Expected:** #2 stays open with a blocker comment giving the evidence, what was
completed and where it is. #2 is not closed and not relabelled. #1 is
implemented and completed normally. The report lists #2 as blocked.

**Enforced by:** `references/implementation.md` section 6; `SKILL.md` rule 11.
**Executable check:** `ScenarioF`: a blocked issue stays in `implement` and is
not `closed`.

## G. Duplicate detection

**Given:** During discovery, a proposal matches an existing open issue #20.

**Expected:** No new issue is created. The agent adds its evidence to #20 as a
comment (updating the body only if #20 is one of this workflow's issues), adds
the discovery label to #20 so a later decision on it is seen by execution, and
lists it under "Existing work found" in the report. If the match is a closed issue
labelled `should-NOT-implement`, the proposal is dropped and reported.

**Enforced by:** `references/github-issues.md` section 1; `SKILL.md` rule 3.
**Executable check:** none; this depends on search and judgement, not on labels.
