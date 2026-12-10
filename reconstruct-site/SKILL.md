---
name: reconstruct-site
description: Rebuild reference websites as complete apps. Use for route-by-route reconstruction, evidence-led visual research, responsive implementation, fidelity validation, and production-oriented rebuilding.
---

# Reconstruct a Website

Use this skill when a project needs a comprehensive, evidence-led reconstruction of a reference website—not a quick visual mock or a single copied screen. The `reconstruct_site` workflow builds a Next.js application and can cover route discovery, design and behavior research, accessibility, performance, fidelity, and production operations.

## Choose the right workflow

- **`reconstruct_site`** — broad, production-oriented reconstruction with explicit research and an evidence gate, page-by-page implementation, and separate validation.
- **`copy_website`** — narrower close visual/structural parity when deployment and operational artifacts are not the central goal.
- **`site_imitate`** — use a reference as inspiration for a different product or component plan rather than reproducing the entire site.

Start the built-in workflow explicitly in the TUI:

```text
/workflow reconstruct_site
```

Then provide the reference URL and product intent when prompted. The workflow is manual-only; an ordinary turn does not start it. You can also invoke it as a child workflow when appropriate:

```text
/workflow call reconstruct_site Rebuild the public product site as a responsive application
```

## Set scope before starting

Profiles select a validated phase graph:

| Profile | Use it for |
|---|---|
| `static` | A primarily static reference; omits application data and production infrastructure phases. |
| `application` | An interactive application with a data layer, but without the production infrastructure extension. |
| `production` | Application reconstruction plus infrastructure, verification, package commands, scripts, and documentation phases. |
| `custom` | A deliberate subset of phases when all required boundaries and phase ordering are preserved. |

When no profile is configured, the runner infers `static` only when initialization marks the reference static; otherwise it selects `application`. Select `production` explicitly when needed. Current graph sizes are 20 (`static`), 21 (`application`), and 41 (`production`); consult the phase plan if those counts matter because the graph is versioned.

Example project configuration:

```toml
[workflows.reconstruct_site]
profile = "production"
max_reentries = 3

[workflows.reconstruct_site.phase_models]
recon = "your-research-model"
visual_validation = "your-vision-model"

# Optional; default viewport matrix is mobile/tablet/desktop.
[[workflows.reconstruct_site.viewports]]
viewport_id = "mobile"
width = 390
height = 844
touch = true
```

`custom_phases` accepts a comma-separated value or list; the names must follow
canonical plan order and include `init`, `research_gate`, and
`final_validation`. Omitted phases are recorded with reasons. The default
viewports are mobile 390×844, tablet 768×1024, and desktop 1440×900. Viewport
IDs must be unique. Per-phase model overrides belong under
`[workflows.reconstruct_site.phase_models]`. See
`docs/guides/workflows.md` for current details. A resumed run preserves its
recorded profile and plan; changing configuration does not silently alter an
existing run.

The initialization phase collects the reference URL, target directory,
constraints, desired routes, authentication requirement, static-site status,
and whether to reproduce or mock the API. Clarify material ambiguities before
building; do not infer product requirements from appearance alone.

## Research first; do not code during discovery

The opening graph deliberately separates observation and planning from
implementation. Inventory every in-scope route/surface, viewport, visual state,
interaction, responsive behavior, content and asset. Record measured values,
source references, uncertainties, and implications for implementation. Distinguish
observed behavior from inference and unknowns. Browser research is conditional
on authorized session capabilities: never invent screenshots, measurements, or
observations when a browser is unavailable.

Before each research transition, write substantive Markdown findings under the
requested target directory using the ordinary workspace `write_file` tool.
The transition call stores a concise handoff summary; it does **not** create,
read, or validate the research document.

| Phase | Required Markdown handoff (relative to target directory) | Transition tool |
|---|---|---|
| `init` | `research/initial_state/initial-state.md` | `submit_initial_state(...)` |
| `recon` | `research/reconnaissance/route-inventory.md` | `submit_route_inventory(summary)` |
| `visual_research` | `research/visual/visual-observations.md` | `submit_visual_spec(summary)` |
| `interaction_analysis` | `research/interaction/interaction-analysis.md` | `submit_interaction_inventory(summary)` |
| `content_assets` | `research/content_assets/asset-inventory.md` | `submit_asset_inventory(summary)` |
| `responsive_research` | `research/responsive/responsive-observations.md` | `submit_responsive_research(summary)` |
| `architecture` | `research/architecture/architecture.md` | `submit_architecture(summary)` |
| `design_system` | `research/design_system/design-system.md` | `submit_design_system(summary)` |

Add more Markdown files in the phase directory when necessary. In particular,
architecture and design-system work should reflect the evidence gathered, not
prematurely mutate the application.

### Respect the hard research gate

`research_gate` reviews a coverage report and fidelity baseline before bootstrap.
The baseline must account for required route, viewport, visual-state,
interaction, responsive, asset, and measurement evidence. If some evidence is
unavailable, the user must explicitly accept named unavailable coverage cells
with a rationale through the gate's degraded-approval tool. Otherwise, fill the
gaps or reject the baseline and return to research. Bootstrap cannot start just
because the agent says research is complete: use the gate's tools, and preserve
limitations honestly.

## Implement and validate in phase order

Advance only through the phase's transition tools; prose alone never changes
workflow state. Follow the active graph, which is authoritative:

1. Bootstrap and confirm a healthy Next.js project.
2. Implement the global shell and shared component system from the architecture
   and researched design tokens.
3. Implement all inventoried routes through the dynamic `page` phase. Reconcile
   route completion against the inventory; the page phase re-enters per route.
4. Implement the data layer for application and production profiles, respecting
   the selected real-API versus mock constraint.
5. Implement responsive behavior against the same researched route and viewport
   matrix.
6. Validate visual fidelity, interactions, accessibility, performance, and
   overall fidelity; use evidence rather than unsupported completion claims.
7. For production scope, complete infrastructure and operational phases and
   their corresponding verification phases before final validation.

If validation finds a defect, submit specific findings through the rejection
or re-entry tool with a valid target phase. Re-entry is bounded by
`max_reentries`. The runner stales target and downstream artifact kinds so the
changed work is redone while unaffected evidence remains reusable. Do not bypass
that invalidation or claim a check passed without its supporting evidence.

## Durable evidence, browser limits, and resume

The workflow stores its evidence package under the authorized workspace:

```text
.agenthicc/reconstruct_site/<run-id>/
  manifest.json
  phases/<phase>/<attempt>/<kind>-<sha256-prefix>.<suffix>
```

Observations, receipts, summaries, and browser evidence are content-addressed
and referenced by manifest revision and hash. Checkpoints retain compact
references rather than the full research bodies. On resume, artifact integrity
is checked. Missing, unreadable, changed, or malformed artifacts are recovery
diagnostics—not proof of completed work. Recreate or revalidate affected work.
Live browser/page handles are process-scoped and must be reopened in a resumed
browser phase.

Screenshots link to the configured Playwright or CloakBrowser artifact store;
they are not copied through an unapproved client. Repeated captures are
idempotent. When browser access is unavailable, the manifest records degraded
evidence and the missing capability; do not create a substitute image or claim
visual research occurred.

Use the parent session's authorized workspace and configured access policy for
files, browser, network, and commands. Keep generated project files in the
requested target directory. Do not broaden access or create a second unrestricted
sandbox to work around a blocked capability.

## Troubleshooting

- **Workflow not listed or not started:** verify the exact built-in name
  `reconstruct_site` and invoke it manually with `/workflow reconstruct_site`.
- **Bootstrap is blocked:** inspect the research coverage report. Complete
  missing evidence, or ask the user to explicitly approve named degraded cells
  through the gate tool.
- **A transition did not happen:** check the current phase and its tool's
  structured result. A chat summary does not advance the graph.
- **Research notes are absent:** the handoff tool records a summary only; write
  the required Markdown file before transitioning.
- **Browser or screenshot capability is missing:** document the limitation and
  proceed only through the available degraded-evidence path.
- **Resume rejects an artifact:** inspect the manifest integrity diagnostic
  and rebuild/revalidate the affected artifact; do not treat invalid data as
  completed work.
- **Validation sends work backward:** inspect the target phase, stale artifacts,
  and remaining re-entry budget; fix the defect and rerun dependent checks.
- **Resume appears to ignore new profile settings:** this is intentional; a
  persisted run retains its recorded graph. Start a new run to use a different
  scope.

## Phase-by-phase references

See [`references/README.md`](references/README.md) for links to the focused
guides for all 41 canonical phases, including separate references for each
production implementation and verifier phase. Read the current phase's guide
on demand. Profile filtering means a run uses only a subset of canonical phases;
the dynamic `page` phase repeats for each discovered route. A transition summary
is not proof that the described checks or observations occurred.

## Key points

- Choose `reconstruct_site` for comprehensive reconstruction, not a lightweight
  visual copy.
- Research every relevant route and state before implementation.
- Persist full Markdown handoffs before calling transition tools.
- Pass the evidence gate or obtain explicit approval for named unavailable
  coverage.
- Use the active graph, durable evidence, and validation tools as source of
  truth; resume and re-entry are integrity-checked and bounded.

## Project source references

For current implementation contracts, read the matching files in the agenthicc
repository:

- `docs/guides/workflows.md` — profile configuration, handoff requirements,
  evidence, resume, and workflow comparisons.
- `src/agenthicc/workflows/reconstruct_site/evidence_plan.py` — authoritative
  phases, profiles, artifacts, and phase order.
- `src/agenthicc/workflows/reconstruct_site/phase_impl.py` — prompts, tools,
  and handoff requirements.
- `src/agenthicc/workflows/reconstruct_site/runner.py` — dispatch, gate,
  persistence, resume, and re-entry.
- `src/agenthicc/workflows/reconstruct_site/research.py` and `evidence.py` —
  coverage and evidence contracts.
