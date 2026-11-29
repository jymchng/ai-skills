# Discovery: from a request to a scoped investigation

Discovery ends with issues on GitHub and a report. It never ends with code.

## Step 1: Restate the intent

Write this down before opening a file. It becomes the first section of the
discovery report.

| Field | Write |
|---|---|
| Request, verbatim | The user's words |
| Primary objectives | What must be true when the work is done (one to five items) |
| Functional requirements | Behaviour the system must have |
| Non-functional requirements | Performance, security, reliability, compatibility, cost |
| Architectural implications | Components likely to change; boundaries likely to move |
| Constraints | Versions, platforms, public APIs that must not break, deadlines, rules in the repository |
| Expected outcomes | How the user will recognise success |
| Areas to investigate | Named parts of the repository, each a unit of investigation |
| Out of scope | What you will deliberately not look at, and why |
| Open questions | Anything you cannot settle from the request or the repository |

If an objective is so unclear that two readings lead to different
investigations, ask the user one question now. Otherwise proceed and list the
uncertainty under open questions.

## Step 2: Choose the breadth

| Mode | Areas to investigate |
|---|---|
| Discovery | The areas the objectives touch, plus what they depend on |
| Focused | One subsystem and its direct callers and tests |
| Audit | Every area in `investigation.md` |

State the mode and the areas at the top of the report. A reader must be able to
see what was not examined.

## Step 3: Decide whether to delegate

Delegate when the areas are independent and together too large to read in one
pass. Do not delegate a small repository: the coordination costs more than the
reading.

| Signal | Decision |
|---|---|
| Fewer than about 50 source files in scope | Investigate yourself |
| Two or more areas with no shared files | One subagent per area |
| An audit of a large repository | Use the role split in `investigation.md` |

The procedure and the brief every subagent receives are in `investigation.md`.

## Step 4: Check what already exists on GitHub

Before investigating code, list the existing issues and pull requests in the
area (`github-operations.md`, section 2). Someone may have reported the gap,
rejected the idea, or have a fix in review. Record what you find; you will need
it for duplicate detection in `github-issues.md`.

A closed issue carrying `should-NOT-implement` is a decision. Do not propose the
same thing again unless the evidence has materially changed, and then say what
changed.

## Step 5: Investigate, analyse, propose

Continue with `investigation.md`, then `gap-analysis.md`, then
`enhancement-proposals.md`.

## Quality gate before creating any issue

- [ ] The intent table is filled in.
- [ ] Every area in scope has findings, or an explicit "nothing found".
- [ ] Every gap has evidence graded as in `gap-analysis.md`.
- [ ] Every proposal maps to at least one gap.
- [ ] Existing issues and pull requests were searched.
- [ ] Nothing in the repository was modified.
