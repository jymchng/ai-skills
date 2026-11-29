# Creating GitHub issues

One issue per proposal. An issue must make sense to someone who never saw the
conversation that produced it.

## 1. Search before you create (mandatory, per proposal)

Run these for every proposal, with two or three different phrasings of its
subject. Commands are in `github-operations.md`, section 2.

1. Open issues.
2. Closed issues.
3. Open and merged pull requests.
4. The code itself: is it already implemented? (A proposal written from stale
   notes may already be done.)
5. Your own other proposals in this run: do two overlap?

Then decide:

| What you found | Do |
|---|---|
| Nothing related | Create the issue |
| An open issue for the same thing | Do not create. Add your evidence to it as a comment (update its body only if it is one of this workflow's issues). Add the discovery label to it and say so in the comment, so that a decision label the user later puts on it is seen by execution. Reference it in the report |
| An open issue that overlaps partly | Create an issue for the remainder only, and link the two |
| A closed issue marked done, and the code confirms it | Drop the proposal. Note it in the report |
| A closed issue marked done, but the gap is still there | Create a new issue that links the old one and shows the evidence it is not resolved |
| A closed issue carrying `should-NOT-implement` | Do not re-propose. Mention it in the report. Re-propose only if the evidence has materially changed, and say what changed |
| An open pull request that implements it | Do not create. Reference the pull request in the report |
| It is already implemented | Drop the proposal |

Record every search and its outcome; the report lists them.

## 2. The discovery label

Every issue this workflow creates carries the discovery label.

1. List the repository's labels.
2. If `emhancements` exists, use it.
3. If it does not, and the repository already has its own established label for
   proposals awaiting triage (for example it is named in `CONTRIBUTING.md` or is
   applied consistently to such issues), use that one and state the substitution
   in the report. A generic `enhancement` label alone is not evidence of this:
   add it as well if it fits, but still use `emhancements`.
4. Otherwise create `emhancements`. The spelling is intentional. Do not
   "correct" it.

Use the same discovery label for every issue in a repository, on every run.

Other labels: add existing labels that fit (`bug`, `documentation`, an area
label). Do not create any other label. Do not add `should-implement`,
`should-NOT-implement` or `question`: those are the user's.

The decision labels must exist for the user to apply them. If any of
`should-implement`, `should-NOT-implement` or `question` is missing from the
repository, tell the user in the report and offer to create it; create it only
if they ask. Creating a label is not applying it.

## 3. Write the issue

Use `templates/enhancement-issue.md`. Every section is required; write "None" in
a section that has nothing, do not delete it.

| Section | Requirement |
|---|---|
| Title | Action-oriented, specific, under about 70 characters. "Add retry with backoff to the HTTP client", not "HTTP improvements" |
| Context | The background and the user intent this serves |
| Problem Statement | The limitation, in one or two sentences |
| Current Behaviour | What happens now |
| Evidence | Paths with lines or symbols at a named commit, commands and their output, links. Each item graded verified or inferred. No hypotheses presented as fact |
| Proposed Enhancement | The direction; alternatives considered |
| Expected Behaviour | What the system does afterwards |
| Acceptance Criteria | A checklist. Each item is objectively checkable by someone else |
| Testing Requirements | Which kinds of test, and what they must demonstrate |
| Dependencies | Issue numbers that must land first; related issues |
| Risks and Considerations | Breaking changes, compatibility, migration, architecture |
| Priority | P0 to P3 with a one-line reason; and size |

### Acceptance criteria that work

A criterion is good if two people would agree whether it is met.

| Weak | Strong |
|---|---|
| "Retries work properly" | "A request that receives HTTP 503 is retried up to 3 times with delays of 1 s, 2 s and 4 s" |
| "Good test coverage" | "A unit test covers each of: success on first try, success on retry, exhaustion" |
| "Docs updated" | "The configuration guide documents `retry.max_attempts` and its default" |

## 4. Create in dependency order

Create issues that others depend on first, so later bodies can cite real issue
numbers. After creating all of them, edit any issue whose dependencies were not
yet numbered.

Write each body to a temporary file and use `--body-file`. After creating,
record the number and URL.

## 5. Quality gate, per issue

- [ ] Searched; not a duplicate.
- [ ] Independently actionable: it can be implemented and verified alone, given
      its stated dependencies.
- [ ] Every evidence item is graded and can be checked by the reader.
- [ ] Acceptance criteria are objective.
- [ ] No implementation detail is fixed without a reason.
- [ ] Carries the discovery label and no decision label.
- [ ] Professional in tone: no speculation about people, no filler.
