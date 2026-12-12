# Validation — visual, interaction and fidelity

Three phases compare the build to the reference. They share one rule: compare evidence, not
impressions, and reject with a specific target when something is wrong.

## Visual validation

Capture implementation screenshots for each registered route at the configured viewports,
alongside the reference screenshots. Compare geometry, spacing, typography, colour, borders,
shadows, images, alignment and responsive behaviour. Use image comparison where available;
subjective inspection alone is not enough. Cite the screenshots you compared.

If it matches, the gate passes. If not, record the discrepancies and move the work back with
`rw.py reopen <phase> --reason "<earliest phase that can fix it>"` — for example
`design_system` for wrong tokens, `component_system` for a wrong shared component, or `page`
for a route-specific defect. Re-entry is bounded and stales downstream work.

## Interaction validation

Exercise the major flows: navigation, search, filtering, forms, dropdowns, dialogs, tabs,
pagination, auth, loading and error handling, the mobile menu. Each should behave like the
traced reference interaction. Record per-flow results.

## Fidelity pass

A final polish pass on small things: 2–4px spacing, font weights, line heights, radii, icon
sizes, container widths, breakpoints, hover and loading states, variant consistency. This is
polish, not re-architecture; architectural problems belong in a `reopen` of an earlier phase.

## Output

`16-visual-validation/visual-validation.md` (+ screenshots), `17-interaction-validation/`,
`20-fidelity-pass/`. Then each phase's gate.

## Failure modes

- "Looks good" with no screenshot comparison.
- Rejecting into a phase that cannot fix the problem, then rejecting again — the re-entry
  budget is finite.
- Treating an earlier approval as proof of the current tree after rework. Re-check.
