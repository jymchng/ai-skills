# The ten-point design review

`scripts/scene_design.py` turns each scene's design spec **plus its files on disk** into a fixed,
ordered review. It reads only files inside the run directory — no browser, no network, no clock —
so the same run directory always produces the same `reports/scene-quality.json`.

A scene must pass all ten points. There is no weighting and no partial pass.

| # | Point | What it decides |
| - | - | - |
| 1 | `design_spec_complete` | The scene emits a complete, schema-valid design spec |
| 2 | `pedagogical_claim_is_teachable` | The claim states what the viewer learns and what it replaces |
| 3 | `technology_is_catalogue_justified` | The chosen surface is justified by a real catalogue entry |
| 4 | `composition_fits_the_stage` | The declared layer stack exists in the scene at 1080×1920 |
| 5 | `typography_is_readable` | Declared type sizes are legible and actually applied |
| 6 | `motion_storyline_covers_the_duration` | The beats span the whole scene, in order |
| 7 | `palette_provenance_is_cited` | Every colour traces to a named source |
| 8 | `contrast_meets_wcag_aa` | Declared colour pairs clear the WCAG AA floor, computed for real |
| 9 | `scientific_accuracy_is_accountable` | Quantitative claims cite a source and a scale |
| 10 | `scene_files_match_the_spec` | Recorded files exist, match their hashes, and prove the surface |

## What the points check

1. Every section present, every field right, no invented field; placeholder words (`todo`, `tbd`,
   `lorem`, …) are rejected outright.
2. `claim` ≥ 8 words, `viewer_takeaway` ≥ 6, `misconception_fixed` ≥ 4, and none is a placeholder.
3. `surface` is a real engine surface; `catalogue_id` is in the catalogue (or one of the
   built-in ids); `justification` ≥ 10 words; the manifest's technology agrees with the spec; a
   catalogue id not on the storyboard shortlist is a failure unless the shortlist needed research.
4. Declared layers are design-system layer names, exist as `data-layer="…"` in the HTML, the
   `text` layer is declared, the scene pins 1080×1920, ≤ 6 elements, `safe_area: true`.
5. Headline in 64–232 px, body ≥ 36 px, headline > body, ≤ 10 words per line, and the exact px
   values appear in the scene's CSS.
6. ≥ 3 beats, strictly increasing `at`, first at 0, last at the duration, each `what` ≥ 3 words.
7. `provenance` names the design system, a catalogue entry or a URL; three distinct hex colours.
8. Every declared pair's real contrast ratio clears its floor: body 4.5:1, large and graphic 3:1.
9. A quantitative scene cites a named/URL source and declares its scale; a non-quantitative scene
   says so in ≥ 5 words and quotes no measurement.
10. Files exist, hashes match, the scene shows evidence of the declared surface (`defineScene(`
    for declarative, `<canvas` for canvas2d, `mountScene(` for React, …).

## Reading a failure

```bash
python3 <skill>/scripts/ys.py review
#   FAIL typography_is_readable: scene-003: headline is 48px; the floor is 64px;
#        the declared type sizes do not appear in the scene (spec/CSS drift)
```

The message names the scene and the reason. Fix the scene, not the wording of the spec: point 4,
5 and 10 exist precisely to catch a spec that describes a scene nobody built.

## Why these points

Each one is a failure that renders perfectly and passes a Chromium audit:

- a headline that names a topic and never states a claim;
- a palette that came from nowhere;
- motion that finishes before the narration does;
- a declared layer stack the page does not have;
- a colour pair the eye dislikes at 2.1:1;
- a "Source:" caption the page never draws.

None of them is visible in the pixels, and all of them are visible in data.

## Adding a scene

A scene with no spec fails point 1, and the other nine report the same absence rather than
passing vacuously. A declaration naming a scene that does not exist is a critical finding in the
accuracy review: it is a claim about a frame nobody made.
