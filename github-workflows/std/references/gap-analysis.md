# Gap analysis and grading evidence

A gap is a difference between what the system should do and what it does,
supported by evidence. No evidence, no gap.

## 1. Grade every statement

Each statement in your findings, issues and reports carries exactly one grade.

| Grade | Means | Minimum support |
|---|---|---|
| **Verified** | You observed it | A `path:line` or symbol you read, or a command you ran with its output, or a link you opened |
| **Inferred** | Follows from verified facts, but you did not observe it directly | The facts it follows from, and the reasoning in one sentence |
| **Hypothesis** | Plausible, untested | What would confirm or refute it |
| **Recommendation** | Your judgement about what to do | The gaps and facts it rests on |

Rules:

- Never raise a grade by rewording. "The cache is never invalidated" is verified
  only if you read every write path; otherwise it is inferred, and say so.
- A claim of absence is verified only with the searches you ran.
- A performance claim is verified only with a measurement. Without one it is a
  hypothesis.
- Something another agent or a document told you is inferred until you check it.
- If a gap would rest on a hypothesis, investigate further or present it as an
  open question, not as an issue.

## 2. Kinds of evidence

File paths and line numbers; symbol names; the relevant code; test cases; test
and benchmark output you produced; documentation; existing issues and pull
requests; external references (standards, library documentation, advisories).
Quote only what is needed, and give the commit the line numbers refer to
(`git rev-parse --short HEAD`), since lines move.

## 3. Find the gaps

For each objective, and for each checklist area in scope, ask whether expected
and actual differ in any of: functionality, architecture, API design,
extensibility, performance, security, reliability, testing, documentation,
developer experience, operations, maintainability.

## 4. Record each gap

| Field | Content |
|---|---|
| ID | `G1`, `G2`, … (used for traceability) |
| Objective | Which user objective it relates to, or "discovered" if none |
| Expected behaviour | What should happen, and on whose authority (the request, the documentation, a standard) |
| Actual behaviour | What happens now |
| Evidence | With grade, as above |
| Impact | Who is affected, how often, how badly |
| Root cause | Only if established; otherwise "not established" |
| If left unresolved | The consequence |

## 5. Quality gate

- [ ] Every gap has at least one verified item of evidence.
- [ ] No root cause is stated that you did not establish.
- [ ] Hypotheses are listed separately as open questions.
- [ ] Each gap names its objective or is marked "discovered".
