# Enhancement proposals

A proposal turns one or more gaps into one independent piece of work the user
can accept or reject on its own.

## 1. Where proposals come from

1. **Gaps against the user's objectives.** Each needs a proposal or an explicit
   reason there is none.
2. **Gaps you discovered.** Do not limit yourself to what was asked. While
   investigating, look for: missing or incomplete capability, better
   abstractions, simplification, extensibility, performance, security, testing,
   observability, developer experience, technical debt, and what newer
   technology now makes possible.

## 2. The value test

Propose only what passes all four. This is what stops issue-count inflation.

| Question | Drop the proposal if |
|---|---|
| Is there verified evidence of a gap? | It rests on a hypothesis or on taste |
| Does someone benefit, concretely? | You cannot name who and how |
| Is it independent? | It only makes sense as part of another proposal: merge them |
| Is it worth a maintainer's time to decide? | It is a trivial fix: batch such items into one "small fixes" proposal |

Ten strong proposals are better than thirty weak ones. Say in the report how
many candidates you dropped and why.

## 3. Scope each proposal

- **One decision per proposal.** If the user might approve half of it, split it.
- **Small enough to verify.** It must have acceptance criteria that can be
  checked objectively.
- **Direction, not design.** Describe what should change and the constraints.
  Do not fix implementation details the implementer should decide, unless the
  evidence requires a particular approach.
- **Decisions before designs.** If a proposal depends on a product choice only
  the user can make, say so; it will probably come back as a `question`.

## 4. Record each proposal

| Field | Content |
|---|---|
| ID | `E1`, `E2`, … |
| Title | Action-oriented: starts with a verb, names the thing |
| Gaps addressed | `G` IDs |
| What should improve | One paragraph |
| Why it matters | Impact on users or maintainers |
| Evidence | From the gaps, with grades |
| Expected benefit | Concrete, and measurable where possible |
| Proposed direction | The approach, and alternatives you considered |
| Dependencies | Other proposals or issues that must come first |
| Risks and trade-offs | Breaking changes, migration, added complexity, cost |
| Priority | From section 5 |
| Size | Small (hours), medium (days), large (a week or more) |

## 5. Priority

Recommend a priority; the user decides.

| Priority | Use when |
|---|---|
| P0 | A defect or security weakness affecting users now |
| P1 | Blocks a stated user objective, or has high impact for modest effort |
| P2 | Clear benefit; not urgent |
| P3 | Nice to have, or large effort for limited benefit |

State the reasoning in one line: impact, urgency, effort.

## 6. Order and dependencies

Build a dependency list: for each proposal, which others must land first. Check
it has no cycle. The recommended implementation order in the report follows
dependencies first, then priority, then smaller before larger.

## 7. Quality gate

- [ ] Every proposal passes the value test.
- [ ] Every proposal cites at least one gap with verified evidence.
- [ ] No proposal bundles unrelated changes.
- [ ] Acceptance criteria can be written for each (try it; if you cannot, the
      proposal is not scoped yet).
- [ ] Dependencies are named and acyclic.
