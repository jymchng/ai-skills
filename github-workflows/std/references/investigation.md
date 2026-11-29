# Investigating a repository

"Thorough" here means: every item below that is in scope has been looked at, and
for each you can say what you found and where.

## 1. Orient (always)

1. Read the contribution and agent rules: `README`, `CONTRIBUTING.md`,
   `AGENTS.md`, `CLAUDE.md`, and any architecture documents.
2. Map the layout: top-level directories, the source root, the test root, build
   and CI configuration. Count files per package to see where the weight is.
3. Find the entry points (CLI, server, library exports) and the public API.
4. Read the dependency manifest and the lock file.
5. Read the CI workflows to learn which checks gate a change.
6. Skim recent history for the areas in scope: `git log --oneline -30 -- <path>`.

## 2. Checklist by area

Investigate the rows that are in scope. For each, the last column is what your
notes must contain.

| Area | Look at | Record |
|---|---|---|
| Structure and architecture | Package boundaries, dependency direction, cycles, oversized modules | Which component owns the behaviour in question; any boundary the change would cross |
| Functionality | The code paths that implement, or would implement, each objective | Whether the behaviour exists, partially exists, or is absent, with the symbol and file |
| Public API and interfaces | Exported symbols, CLI flags, config keys, wire formats | What is public and therefore costly to change |
| Abstractions and patterns | How similar features are already built | The convention a new change must follow |
| Dependencies and integrations | Third-party libraries, external services, version pins | Constraints and upgrade risks |
| Configuration | How settings are loaded, merged, validated, documented | Where a new option would go |
| Extensibility | Plugin points, hooks, registries | Whether the need can be met without changing core code |
| Error handling | What is raised, caught, retried, logged, surfaced to the user | Silent failures, swallowed exceptions, unclear messages |
| Security | Input validation, authentication, secrets, permissions, sandboxing, unsafe calls | Concrete weaknesses, each with the path that reaches it |
| Performance | Hot paths, I/O in loops, blocking calls, unbounded growth, existing benchmarks | Measured numbers where you can obtain them; otherwise mark as hypothesis |
| Reliability | Concurrency, cancellation, crash recovery, idempotency, timeouts | Failure modes and what happens in each |
| Documentation | User guides, API reference, examples, changelog | Statements that contradict the code; undocumented behaviour |
| Unit, integration, end-to-end tests | What each suite covers; what it mocks | Behaviour with no test; tests that assert nothing meaningful |
| Coverage | The coverage report if one exists, or how to produce one | Uncovered code in the areas in scope |
| CI/CD | Workflows, required checks, release process | Checks that do not run, or pass without testing anything |
| GitHub issues and pull requests | Open and closed, in the area | Prior reports, rejections, work in progress |

## 3. Rules of investigation

- **Absence needs a search.** Before writing "X is missing", search for it by
  name, by synonym and by behaviour, in source, tests and documentation. Record
  the searches you ran. "I did not see it" is not a finding.
- **Read the call chain.** Follow a behaviour from its entry point to where it
  takes effect. A conclusion drawn from one file is an inference.
- **Run things when you can.** A passing or failing command is stronger evidence
  than a reading. Run only read-only or sandboxed commands during discovery: the
  test suite, a linter, a benchmark, the program's `--help`. Do not change files.
- **Record as you go.** For each finding note the path, the line or symbol, and
  how you know. You will not reconstruct this later.
- **Stop when it stops changing.** When two further probes of an area produce no
  new finding, the area is done.

## 4. Delegating to subagents

Split by area, never by file list, so that no two agents read the same code for
the same purpose.

| Role | Responsibility |
|---|---|
| Architecture Researcher | Structure, boundaries, dependency direction, structural limits |
| Functional Researcher | What exists against each requirement |
| Code Quality Researcher | Maintainability, duplication, dead code, technical debt |
| Testing Researcher | Test suites, coverage, CI checks |
| Performance Researcher | Hot paths, benchmarks, resource growth |
| Security Researcher | Security and reliability weaknesses |
| Documentation Researcher | Completeness and accuracy of documentation |

Use only the roles the scope needs. A focused investigation may need one.

### The brief each subagent receives

A subagent knows only what you tell it. Give it all of:

1. The user's intent table from `discovery.md`.
2. Its area, and the areas other agents hold, so it does not duplicate them.
3. The checklist rows that apply to it.
4. An instruction that it is read-only: no file edits, no commits, no issues.
5. The required output format (below).
6. A length limit.

### Required output from each subagent

```
## Findings: <area>
For each finding:
- Statement
- Grade: verified | inferred | hypothesis
- Evidence: path:line or symbol, the command run and its result, or the link
- Searches run (for any claim of absence)
## Not examined
<what it did not look at, and why>
```

### Consolidating

You are responsible for what the subagents report.

1. Merge duplicate findings; keep the stronger evidence.
2. Where two agents disagree, read the code yourself and settle it.
3. Spot-check: re-verify by hand every finding a proposal will depend on. A
   subagent's "verified" is your "inferred" until you have checked it.
4. Carry each agent's "not examined" list into the report.
