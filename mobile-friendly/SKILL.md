---
name: mobile-friendly
description: "Turn an existing web application or website into an excellent mobile experience through an evidence-driven, gated, resumable workflow: interrogate the real app first, record findings on disk, analyse gaps, propose and research solutions, design the mobile architecture, then implement, test at real viewports and re-interrogate. Framework-agnostic (React, Next.js, Vue, Nuxt, Angular, Svelte, SolidJS, Astro, plain HTML/CSS/JS). Use when asked to make an app or site mobile-friendly or responsive, fix a broken mobile layout, add mobile navigation, adapt a dashboard, table, kanban board, editor or checkout flow for phones, audit mobile usability, or run `/mobile-friendly [scope] [--audit-only]`. Not for building a native app or a new design from scratch."
compatibility: "Needs a way to run the app and drive a browser at set viewports (Playwright, Puppeteer, Chrome DevTools or a browser tool) for interrogation and testing; Python 3.9+ (stdlib only) for scripts/mf.py. If a browser cannot be driven, say so, document it as a limitation at the affected gates, and do not claim verified results. Subagents are optional."
license: MIT
---

# /mobile-friendly

Make an existing web application genuinely good on a phone. Not a narrower desktop: mobile has
touch, small viewports, virtual keyboards, safe areas and different navigation expectations,
and the result is designed around them while preserving every function and the product's identity.

**The one rule that shapes everything: never write mobile CSS or change a component until the
real application has been interrogated and the findings are saved to disk.** `scripts/mf.py`
enforces this: implementation stays locked until gates 0-7 pass.

## Invocation

```
/mobile-friendly                       entire application
/mobile-friendly dashboard             a named section, route, or workflow
/mobile-friendly /projects
/mobile-friendly checkout workflow
/mobile-friendly --audit-only          Phases 0-7 only; ZERO application code changes
```

Default to the whole application. Ask one concise question only if the scope is ambiguous *and*
it materially changes the work. Resume an interrupted run from disk (`mf.py status`); never
rely on conversation history. All artefacts live in `artifacts/mobile-friendly/` of the target
repository. Never overwrite the project's own docs; do not commit artefacts or screenshots
unless the user asks.

## Tooling: `scripts/mf.py`

Run from the target repository root (`python3 <skill>/scripts/mf.py ...`).

| Command | Purpose |
| - | - |
| `init [--scope S] [--audit-only]` | Create the artefact tree and stubs, record mode, snapshot the application |
| `status` | Gates passed, next action (use this to resume) |
| `gate N` | Verify phase N's outputs; record the gate only if it passes. Strictly ordered. Gates 1, 9 and 10 also check `surface-inventory.md`; gates 9-10 require a `VERDICT:` line per results file |
| `guard` | Fail if any application file changed since `init` (pre-implementation) |
| `allow GLOB REASON` | Record a legitimate tooling side-effect (e.g. a lockfile touched by the baseline test run) |
| `begin-implementation` | Re-verify gates 0-7 and the guard, then unlock Phase 8. Refused in audit-only |
| `verdict --results F --checks N --script S [--fail K] [--viewports V] [--write]` | Print the `VERDICT:` line for a results file, or write it into the file. Refuses a missing count, a non-numeric count, a script that names nothing reproducible, or a second verdict in one file |

Each stub starts with `<!-- mf:status=TODO -->`. Replace `TODO` with `DONE` only when the file is
genuinely complete; gates reject stubs, thin files, missing screenshots, untraceable IDs,
unrevisited P0/P1 findings, results files with no `VERDICT:` line, and surfaces that were never
opened or never re-tested. A gate that cannot pass for lack of access or tooling gets a
documented limitation (`limitations.md` where the gate supports it; otherwise stop and ask the
user). Never edit state.json, never fake a marker, never skip a gate.

## Workflow

Read the reference named for a phase when you reach it, not before.

| Phase | Do | Output directory | Gate |
| - | - | - | - |
| 0 Reconnaissance | Repo, stack, docs, instructions, design system, existing responsive code; run app, tests, build; baseline screenshots. Read AGENTS.md/CLAUDE.md first and obey them. | `00-reconnaissance/` | `gate 0` |
| 1 Interrogation | Drive the live app: every route, **plus every surface** (tab, panel, drawer, modal, menu, form, state) recorded in `surface-inventory.md`, at 8 viewports, with real touch interactions and the keyboard open. [interrogation.md](references/interrogation.md) | `01-interrogation/` | `gate 1` |
| 2 Findings | Persist structured findings `MF-NNN` with evidence. [templates/findings.md](templates/findings.md) | `02-findings/` | `gate 2` |
| 3 Gap analysis | Classify (Critical/High/Medium/Low/Opportunity); separate bugs from intentional desktop/mobile differences. | `03-gap-analysis/` | `gate 3` |
| 4 Proposal | Each enhancement `ENH-NNN` cites findings; minimal redesign. | `04-enhancement-proposal/` | `gate 4` |
| 5 Research | Only now: existing stack first, then candidates, with authoritative sources. [component-research.md](references/component-research.md) | `05-design-research/` | `gate 5` |
| 6 Architecture | Breakpoints from content, navigation, per-component behaviour, touch, a11y. [responsive-layouts.md](references/responsive-layouts.md), [navigation-patterns.md](references/navigation-patterns.md), [component-adaptation.md](references/component-adaptation.md), [touch-interactions.md](references/touch-interactions.md), [accessibility.md](references/accessibility.md) | `06-mobile-architecture/` | `gate 6` |
| 7 Plan | Milestones, dependencies, task register, measurable acceptance criteria per ENH, regression risks. | `07-implementation-plan/` | `gate 7` |
| 8 Implement | `begin-implementation`, then build. Update the task register as you go. | `08-implementation/` + task register | `gate 8` |
| 9 Test | 9 viewports, layout, interactions, keyboard, a11y, regression, before/after screenshots *looked at* or explicitly not. Every claim backed by a script that exits non-zero, its numbers quoted as a `VERDICT:` line. [testing-strategy.md](references/testing-strategy.md), [verification-harness.md](references/verification-harness.md) | `09-testing/` | `gate 9` |
| 10 Re-interrogate | Repeat Phase 1 on the changed app; revisit every P0/P1, every affected route/shared component and **every surface key** from the inventory; fix or document; loop until criteria are met. | `10-final-report/` | `gate 10` |
| 11 Report | [templates/implementation-report.md](templates/implementation-report.md); claim only what was verified. [quality-checklist.md](references/quality-checklist.md) | `10-final-report/` | `gate 11` |

Phase gates in plain terms: gates 0-7 must pass before any application file is touched. A phase
is not done because its files exist; it is done because `mf.py gate N` passes *and* you can
point to the evidence.

### Audit-only mode

`init --audit-only` creates stubs for Phases 0-7 only and records the mode. The guard fails any
gate if an application file changed, `begin-implementation` is refused, and gates 8-11 do not
exist. Finish by reporting findings, proposal, research, architecture and plan. Do **not** say
the application is now mobile-friendly. Running the app, tests and build is allowed; if that
modifies tracked files, revert them or `allow` them with a reason.

### Subagents (optional)

Use them for investigation depth, not for parallel redesign. Roles, briefs and consolidation
rules: [orchestration.md](references/orchestration.md). The primary agent owns the architecture
and the implementation; subagents save findings to disk with evidence. With no subagents, play
the same roles sequentially, ending with the adversarial review before Gate 4 and Gate 7.

## Non-negotiable rules

1. **Evidence over assumption.** Every finding cites a screen, viewport, and screenshot or
   source. Do not invent problems; an intentional desktop/mobile difference is not a defect.
   Evidence for a *fix* is a script that fails when the fix regresses — see rule 9.
2. **Preserve functionality.** Nothing is removed or hidden without an equivalent mobile path.
   No feature depends on hover or on a gesture alone.
3. **Respect identity.** Reuse tokens, type, colour, components and conventions. No unrequested
   glassmorphism, gradients, shadows or animation.
4. **Extend the existing stack before adding to it.** No dependency chosen before Phase 5, none
   without a recorded decision, and every library/API verified against the project's framework
   version. Never fabricate research or capabilities.
5. **Mobile is a distinct interaction model:** touch targets about 44x44 CSS px, safe areas,
   virtual keyboard, reachable primary actions, WCAG 2.2 AA where applicable, reduced motion.
6. **Desktop must not regress.** Preserve routes, URLs, API contracts, state, auth and
   keyboard accessibility. No mocks standing in for real functionality.
7. **Test real workflows,** not only "fits the viewport". Look at screenshots; if you cannot
   see one, say so once and replace the judgement with measurement. Do not claim accessibility
   compliance without verification. Never attribute baseline failures to your work.
8. **No authentication bypass.** Use provided test accounts or existing sessions only; document
   screens you could not reach.
9. **Measured, not asserted.** A results file states what a harness printed, not what you believe.
   Keep the harness in the repository, make it exit non-zero, quote its count in a `VERDICT:`
   line, and measure the property rather than a proxy for it (hit area, not painted box;
   container overflow, not viewport overflow; every surface, not the one that happens to be
   mounted). See [verification-harness.md](references/verification-harness.md).

## Prohibited

Starting with CSS before interrogation; treating the homepage as the app; treating one page as
its surfaces; shrinking widths and fonts as "responsive"; dropping features to simplify;
hover-only or gesture-only essentials; unlabelled icon buttons; unjustified or device-model
breakpoints; screenshot-only verification; **a results file with no machine-checkable verdict**;
declaring a fix verified because your own script passed without an independent witness;
declaring done without testing workflows; ignoring desktop; untraceable findings; overwriting
project docs.

## Done when

`mf.py status` shows every gate for the run mode passed, the final report exists with verified
claims and explicit limitations, all P0/P1 findings are fixed or consciously deferred, primary
navigation and major workflows work at 375px, there is no unintended horizontal overflow, the
virtual keyboard does not hide form controls, desktop still works, the project's own tests, lint,
types and build match or beat the baseline, **every surface in `surface-inventory.md` was opened
and scanned, and each results file quotes a `VERDICT:` line from a harness that exits non-zero**.
The final report says which claims are measurements and which — if any — are unaided visual
judgement, because those are different claims and only the user can settle the second.
In audit-only mode: gate 7 passed and the working tree is untouched outside `artifacts/`.

## References

| File | Read at |
| - | - |
| [interrogation.md](references/interrogation.md) | Phases 0-2 |
| [orchestration.md](references/orchestration.md) | Delegation |
| [component-research.md](references/component-research.md) | Phase 5 |
| [responsive-layouts.md](references/responsive-layouts.md) | Phase 6 |
| [navigation-patterns.md](references/navigation-patterns.md) | Phases 5-6 |
| [component-adaptation.md](references/component-adaptation.md) | Phases 6, 8 |
| [touch-interactions.md](references/touch-interactions.md) | Phases 6, 8 |
| [accessibility.md](references/accessibility.md) | Phases 1, 6, 9 |
| [testing-strategy.md](references/testing-strategy.md) | Phases 0, 9, 10 |
| [verification-harness.md](references/verification-harness.md) | Phases 1, 8, 9, 10 (building the assertions) |
| [quality-checklist.md](references/quality-checklist.md) | Phases 10-11 |
