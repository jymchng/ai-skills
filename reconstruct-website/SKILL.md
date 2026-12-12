---
name: reconstruct-website
description: "Reconstruct a reference website as a working application through an evidence-gated, resumable workflow: register every route, measure the real design and behaviour (visual, interaction, responsive, assets), pass a hard research gate on typed evidence, then bootstrap, build the shared shell and components, implement every route, and validate fidelity, interactions, accessibility and performance before claiming completion. Use when asked to rebuild, clone or faithfully recreate a website or web app from a URL or screenshots, reproduce a reference site's pages, navigation, forms and flows in a new codebase, or audit what it would take to reconstruct a site; also for `/reconstruct-website <url>` with an optional `--profile static|application|production` or `--audit-only`. Not for copying a single page's CSS or for generic design work with no reference to reproduce."
compatibility: "Needs a way to drive a browser at set viewports and take screenshots (Playwright, Puppeteer, Chrome DevTools or a browser tool) to observe the reference and validate the build; Python 3.9+ (stdlib only) for scripts/rw.py. If a browser cannot be driven, record those coverage cells as unavailable and approve them explicitly degraded — never invent observations. The target stack is taken from the user's constraints; the default assumption is a modern React/Next.js app."
license: MIT
---

# /reconstruct-website

Rebuild a reference site as a real application, not a lookalike screenshot. Research comes
first and is gated: nothing under the target directory may be implemented until every route's
required evidence exists or is explicitly accepted as unavailable.

**The rule that shapes everything: never write implementation code until `rw.py` reports the
research gate passed.** `scripts/rw.py` enforces it — implementation stays locked, and every
later phase checks the files that phase was supposed to leave behind.

## Invocation

```
/reconstruct-website https://example.com
/reconstruct-website https://example.com --profile production
/reconstruct-website https://example.com --audit-only
/reconstruct-website /pricing --scope "pricing and checkout"
```

Default profile is `application`. `static` drops the data layer and all production
infrastructure; `production` adds the infrastructure/verification pairs; `--audit-only` stops
after the research gate and never writes application code. If the reference URL or the target
directory is genuinely ambiguous, ask one focused question; otherwise proceed.

Artefacts live in `artifacts/reconstruct-website/` of the target repository. Never commit them
or screenshots unless asked, and never overwrite the project's own docs.

## Tooling: `scripts/rw.py`

Run from the target repository root (`python3 <skill>/scripts/rw.py ...`).

| Command | Purpose |
| - | - |
| `rw.py init --url U --target D [--profile P] [--viewport id:WxH[:touch]] [--phases ...] [--max-reentries N]` | Create the artefact tree, stubs, coverage inputs and baseline snapshot |
| `rw.py status` | Phase states, coverage counts, next action — use this to resume |
| `rw.py route /path [--states loaded,empty] [--interactions page,menu] [--status observed\|excluded\|unavailable --reason R]` | Register a discovered route/surface; builds the coverage matrix |
| `rw.py observe --route / --viewport mobile --kind screenshot\|measurement\|interaction_trace\|responsive_observation --artifact PATH [--phase P]` | Attach typed evidence to the matching cell(s) |
| `rw.py matrix` | Coverage counts and blocking cell IDs |
| `rw.py approve --summary TEXT` / `rw.py approve --degraded IDS --rationale TEXT` | Pass the research gate, or accept named unavailable cells |
| `rw.py gate PHASE` | Validate one phase's documents/evidence in plan order; records it only on success |
| `rw.py reopen PHASE --reason TEXT` | Controlled re-entry: stales that phase and everything after it |
| `rw.py begin-implementation` | Re-verify the research gate and the guard, then unlock implementation |
| `rw.py verdict complete --summary S` / `verdict blocked --issue I` | Record the final outcome |
| `rw.py guard` / `rw.py allow GLOB REASON` / `rw.py evidence` | Change guard, recorded tooling side-effects, manifest hash check |

Documents begin `<!-- rw:status=TODO -->`; flip to `DONE` only when genuinely complete.
Gates reject stubs, thin files, missing screenshots, unmentioned viewports, undocumented
routes, incomplete cells, stale baselines and tampered evidence. Re-entry is bounded by
`--max-reentries`. Never edit `state.json`, never fake a marker, never skip a gate.

## Workflow

Read the reference for a stage when you reach it, not before. Phases marked *research* write
only under the artefact tree; *implementation* phases start after the gate.

| # | Phase | Do | Gate |
| - | - | - | - |
| 1 | `init` | Record the reference, target, constraints, route scope and policies. Ask, don't guess. [references/init.md](references/init.md) | `gate init` |
| 2 | `recon` | Inventory every route/surface, state and interaction; register each with `rw.py route`. [references/recon.md](references/recon.md) | `gate recon` |
| 3 | `visual_research` | Measure typography, spacing, colour, borders, shadows; capture screenshots per route and viewport. [references/visual-research.md](references/visual-research.md) | `gate visual_research` |
| 4 | `interaction_analysis` | Trace triggers, behaviour, state changes; interaction kinds required from `application` up. [references/interaction-analysis.md](references/interaction-analysis.md) | `gate interaction_analysis` |
| 5 | `content_assets` | Inventory content and media with real dimensions and a reuse/licensing decision. [references/content-assets.md](references/content-assets.md) | `gate content_assets` |
| 6 | `responsive_research` | Observe every configured viewport; do not infer mobile from desktop. [references/responsive-research.md](references/responsive-research.md) | `gate responsive_research` |
| 7 | `architecture` | Route structure, server/client boundaries, data flow, shared components. [references/architecture.md](references/architecture.md) | `gate architecture` |
| 8 | `design_system` | Tokens and component map derived from measured evidence. [references/design-system.md](references/design-system.md) | `gate design_system` |
| 9 | `research_gate` | Complete the coverage report, run `rw.py approve`, record the baseline hash. [references/research-gate.md](references/research-gate.md) | `gate research_gate` |
| — | | `rw.py begin-implementation` unlocks the rest | |
| 10 | `bootstrap` | Create the project and prove typecheck, lint, build and dev server health. [references/bootstrap.md](references/bootstrap.md) | `gate bootstrap` |
| 11 | `global_shell` | Root layout, header, navigation, footer, theme. [references/global-shell.md](references/global-shell.md) | `gate global_shell` |
| 12 | `component_system` | Shared components over the primitives; no one-off duplicates. [references/component-system.md](references/component-system.md) | `gate component_system` |
| 13 | `page` | Implement each registered route, one section per route, compared to its reference. [references/page.md](references/page.md) | `gate page` |
| 14 | `data_layer` | Data access, caching, loading/error states, mock boundaries (application+). [references/data-layer.md](references/data-layer.md) | `gate data_layer` |
| 15 | `responsive_pass` | Verify implemented layouts at every viewport. [references/responsive-pass.md](references/responsive-pass.md) | `gate responsive_pass` |
| 16 | `visual_validation` | Compare implementation screenshots to the reference. [references/validation.md](references/validation.md) | `gate visual_validation` |
| 17 | `interaction_validation` | Test the major flows against reference behaviour. [references/validation.md](references/validation.md) | `gate interaction_validation` |
| 18 | `accessibility` | Semantic HTML, keyboard, focus, labels, contrast, dialogs. [references/accessibility.md](references/accessibility.md) | `gate accessibility` |
| 19 | `performance` | Client bundles, images, caching, layout stability. [references/performance.md](references/performance.md) | `gate performance` |
| 20 | `fidelity_pass` | Polishing pass on 2–4px spacing, weights, radii and states. [references/validation.md](references/validation.md) | `gate fidelity_pass` |
| 21–40 | production pairs | `sqlite_db`/`verify_sqlite`, `prisma`/`verify_prisma`, `tanstack_query`/`verify_tanstack`, `env_config`/`verify_env`, `docker`/`verify_docker`, `netlify`/`verify_netlify`, `caddy`/`verify_caddy`, `package_commands`/`verify_package`, `scripts`/`verify_scripts`, `docs`/`verify_docs`. [references/production.md](references/production.md) | each pair's gate |
| 41 | `final_validation` | Run every check, record the verdict, write the report. [references/final-validation.md](references/final-validation.md) | `gate final_validation` |

Phase numbers are canonical plan positions; a profile runs a subset. `rw.py status` shows
exactly which phases your run contains and what is next.

### Audit-only

`init --audit-only` creates no implementation stubs and records the mode. Gates stop at
`research_gate`; `begin-implementation` and every implementation gate are refused. Finish by
reporting the route inventory, research findings, architecture, design system and the gate
decision. Do **not** claim the site was rebuilt. Observing the reference, running the existing
project's tests and build is allowed; revert or `allow` any tracked file they modify.

## Non-negotiable rules

1. **Evidence over assertion.** Every coverage cell needs a typed artifact or an explicit
   unavailable/waived status with a reason. A measurement is a number, not an adjective.
2. **Observe, don't infer.** If the browser cannot reach a state, say so. Never fabricate a
   screenshot, measurement or interaction.
3. **Scope is explicit.** Routes you will not build are `excluded` with a reason; routes you
   cannot reach are `unavailable`, and must be listed exactly at the gate.
4. **Reuse only what is legitimate.** Record the basis for each asset; recreate what must not
   be copied and note the equivalent approach.
5. **Respect the target stack.** Follow the project's constraints and existing conventions.
   Introduce a dependency only with a recorded decision.
6. **Don't regress what exists.** Preserve routes, URLs, API contracts, auth and keyboard
   accessibility; no mock standing in for real functionality.
7. **Validate with the rendered result.** Screenshots and measured comparison, not "looks
   right". Never claim accessibility or performance compliance without evidence.
8. **No authentication bypass.** Use provided test accounts or existing sessions; document
   unreachable screens.

## Prohibited

Coding during research; treating the homepage as the site; cloning markup while inventing
behaviour; vague visual notes ("clean and modern"); claiming fidelity without comparing
screenshots; bypassing the research gate with a prose "approved"; silent scope cuts; copied
assets without a licence basis; declaring done with a failing build, console errors, missing
routes or unverified responsive behaviour.

## Done when

Every gate in the run's plan has passed, `verdict` is recorded, the final report exists with
explicit limitations, every registered route is implemented and compared to its reference,
no console errors or broken assets remain, responsive layouts are verified at each configured
viewport, and the project's own typecheck, lint, tests and production build pass.

## References

| File | Read at |
| - | - |
| [init.md](references/init.md) | Phase 1 |
| [recon.md](references/recon.md) | Phase 2 |
| [visual-research.md](references/visual-research.md) | Phase 3 |
| [interaction-analysis.md](references/interaction-analysis.md) | Phase 4 |
| [content-assets.md](references/content-assets.md) | Phase 5 |
| [responsive-research.md](references/responsive-research.md) | Phases 6, 15 |
| [architecture.md](references/architecture.md) | Phase 7 |
| [design-system.md](references/design-system.md) | Phase 8 |
| [research-gate.md](references/research-gate.md) | Phase 9 |
| [bootstrap.md](references/bootstrap.md) | Phase 10 |
| [global-shell.md](references/global-shell.md) | Phase 11 |
| [component-system.md](references/component-system.md) | Phase 12 |
| [page.md](references/page.md) | Phase 13 |
| [data-layer.md](references/data-layer.md) | Phase 14 |
| [validation.md](references/validation.md) | Phases 16, 17, 20 |
| [accessibility.md](references/accessibility.md) | Phase 18 |
| [performance.md](references/performance.md) | Phase 19 |
| [production.md](references/production.md) | Phases 21–40 |
| [final-validation.md](references/final-validation.md) | Phase 41 |
