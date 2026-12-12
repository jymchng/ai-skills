# Scenes — authoring, the two declarations, and the audit

One directory per storyboard scene, on top of the shared engine the runner installed at
`animations/shared/`.

## The scene contract

```
animations/scene-001/
  index.html      # one #scene root at 1080x1920, data-scene-id="scene-001"
  styles.css
  animation.js    # declarative scenes only
```

Every scene answers one question: *render the frame for timestamp t*. The runtime drives all
drawing surfaces from `window.__sceneSeek(t)` and sets `window.__sceneReady` when nothing is
pending. That is the whole contract.

Rules that make frames reproducible:

- No `Math.random`, no `Date.now`, no reliance on `requestAnimationFrame` timing.
- A surface is a pure function of `t`.
- Link the engine relatively, exactly as `animations/shared/scene-template/index.html` does:
  `../shared/css/design-system.css`, `../shared/js/runtime.js`, `../shared/components/<x>.js`.
- `#scene` carries `data-scene-id="scene-NNN"` and `data-scene-duration`, and is 1080×1920.
- Declarative scenes call `defineScene(id, factory)` before the runtime boots and declare a
  seekable timeline.
- A React scene copies `template/engine/react/scene-template.html`, imports its component from
  `../shared/build/scene.bundle.js`, and calls `mountScene(#scene, Component, {duration})`. It has
  no `animation.js`; the component renders a pure function of the timestamp, with
  `frameloop="never"` on the R3F canvas.

## Five surfaces, one seek contract

| Surface | Use |
| - | - |
| `declarative` | DOM/SVG attribute updates from timeline tracks — the cheapest path |
| `canvas2d` | `Shorts.canvas2d(canvas, {draw(ctx, t, size)})` |
| `svg` | `Shorts.svg(...)` or plain SVG with a seek function |
| `webgl` | `Shorts.webgl(canvas, {fragment, uniforms(t)})` — a compile error throws instead of drawing nothing |
| `three` / `react` / `react-three` | A 3D world or a mounted React tree from the shared bundle |

A blank frame from a failed shader is the failure this list exists to prevent: a compile or
link error must throw, because a blank frame captured as if it were the design passes every
subsequent check.

## The scene manifest

`rendering/scene-manifest.json` records each scene's id, duration, technology and **file
hashes**:

```json
{
  "scenes": [
    {"id": "scene-001", "duration": 8, "technology": "declarative",
     "files": {"index.html": "<sha256>", "styles.css": "<sha256>"}}
  ]
}
```

The hashes are how the review proves the files it read are the files the manifest describes.

## The design spec

`rendering/scene-design.json` — one spec per scene with exactly these eight sections and no
other fields:

| Section | Fields |
| - | - |
| `pedagogical_claim` | `claim`, `viewer_takeaway`, `misconception_fixed` |
| `technology` | `surface`, `catalogue_id`, `justification` |
| `composition` | `focal_point`, `layers`, `max_elements`, `safe_area` |
| `typography` | `headline_px`, `body_px`, `font_family`, `max_words_per_line` |
| `motion_storyline` | `beats` (`at`, `what`) |
| `palette` | `provenance`, `background`, `foreground`, `accent` |
| `accessibility` | `contrast_pairs`, `alt_text`, `reduced_motion_note` |
| `scientific_accuracy` | `quantitative`, `data_source`, `scale`, `note` |

Hard limits: headline ≥ 64 px, body ≥ 36 px, headline > body, ≤ 10 words per line, ≤ 6
composition elements, `safe_area: true`, ≥ 3 beats starting at 0 and ending at the duration,
three distinct hex colours. See [design-review.md](design-review.md) for the full ten points.

## The accuracy declaration

Every scene declares whether it is quantitative, at write time, through the declaration tool (or
the same JSON by hand in `rendering/scene-accuracy.json`):

- a quantitative scene names its source (name, http(s) URL, retrieval date), the **exact caption
  string the frame renders**, the scale kind, every axis with its visible label, unit and real
  min/max, and every statistic on screen with its source;
- a scene with no measurement declares `quantitative: false` and says so, and its frames must
  then contain no measurement at all;
- axes are marked with `data-axis` **and** `data-axis-label`; an unlabelled axis is a defect;
- a cropped value axis sets `zero_baseline: false` **and** `break: true` and draws a visible
  break marker; a log axis is never disguised as linear.

See [accuracy-review.md](accuracy-review.md) for the eight points and the failure modes they
catch.

## The audit

`validate_scenes` is a second, independent look: open every scene in headless Chromium and check
console errors, failed requests, missing assets, fonts, clipping, overlap, 1080×1920 geometry,
and a deterministic double render of the same timestamp. Write
`reports/scene-validation.json` with `ok` and any findings. Then read
`reports/scene-quality.json` and `reports/scene-accuracy.json`: both gates run again here, and a
green Chromium audit with a failing review point still returns the run to repair.

## Reviewing locally

```bash
python3 <skill>/scripts/ys.py review          # both reviews, every scene
python3 <skill>/scripts/ys.py review --json   # the reports
python3 <skill>/scripts/ys.py gate generate_scenes
python3 <skill>/scripts/ys.py gate validate_scenes
```

## Failure modes

- A beautiful spec the scene never implements: a declared headline size nowhere in the CSS, a
  declared layer the HTML does not have, a declared surface with no evidence in the files.
- A `Canvas` scene painting `fillText("66%")` that nothing declares.
- Fixing the spec instead of the scene to make a point pass. The review reads both, and
  deliberately fails on the disagreement.
