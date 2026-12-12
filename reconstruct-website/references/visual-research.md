# Visual research — measure, don't describe

Capture a reference screenshot for every route at every configured viewport, then measure.
"Clean modern design" is not evidence; "card radius ≈ 12px, padding 24px, body 16/26,
max-width 1200px" is.

## Measure

- Typography: families, fallbacks, sizes, weights, line heights, letter spacing, the scale.
- Spacing: base unit, section rhythm, component padding and gaps.
- Layout: container widths, grid columns, gutters, breakpoints in use.
- Colour: foreground/background pairs, borders, accents, gradients; sample exact values.
- Surfaces: radii, shadows, dividers, hover/focus/active/disabled treatments.
- Imagery: aspect ratios, cropping, borders, overlays.

Record the values with the element and viewport they came from, and the tolerance you will
accept when comparing the implementation (the baseline default is 1 CSS px of geometry).

## Attach evidence

Each screenshot is typed evidence for a cell. Record it as you take it:

```bash
python3 <skill>/scripts/rw.py observe --route / --viewport mobile \
  --kind screenshot --artifact artifacts/reconstruct-website/03-visual-research/screenshots/root-mobile.png \
  --phase visual_research
python3 <skill>/scripts/rw.py observe --route / --viewport mobile \
  --kind measurement --artifact artifacts/reconstruct-website/03-visual-research/measurements.json \
  --phase visual_research
```

`--route`, `--viewport`, `--state` and `--interaction` select which cells receive the artifact;
`--cells` targets explicit cell IDs from `rw.py matrix` output. A cell is complete only when
it holds every kind its profile requires — a screenshot without a measurement is not enough.

## Output

`03-visual-research/visual-observations.md`, `measurements.md`, and `screenshots/`, all
complete. Then `rw.py gate visual_research`, which requires every registered route in the
observation document and at least one screenshot (or a `limitations.md` explaining that the
browser was unavailable).

## Failure modes

- Inferring mobile from a desktop screenshot. That belongs to `responsive_research` and must be
  observed.
- Attaching one screenshot to every cell. Each cell is a distinct route/viewport/state
  obligation; reuse is only honest when the frames really are identical, and the document
  should say why.
