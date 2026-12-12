# Storyboard — timing, visuals, and the technology decision

`storyboard/storyboard.json` plus a readable `storyboard.md`. The scenes defined here are the
scenes that will be authored; nothing appears later that was not planned here.

## Per scene

```json
{
  "scenes": [
    {
      "id": "scene-001",
      "title": "Two particles, one state",
      "start": 0,
      "duration": 8,
      "narration": "Take two particles created together.",
      "subtitle": "Take two particles created together.",
      "visual": "two dots appear, then a soft link draws between them",
      "technology": "declarative",
      "layers": ["background", "diagram", "text"],
      "on_screen_text": ["one shared state"],
      "transition_in": "fade",
      "transition_out": "cut",
      "stock_footage": null,
      "quantitative": false
    }
  ]
}
```

Required by the gate: `id`, `title`, `duration` (positive), `narration`, `visual`. Durations must
**sum to at least 60 s**; target 65–90 s. Gate the whole board before moving on:

```bash
python3 <skill>/scripts/ys.py gate storyboard
```

## Choosing the technology

Do not improvise. For each scene, decide the drawing surface from the resource catalogue's
ranked shortlist, and record the choice and its reason in the storyboard. See
[resources.md](resources.md) for the intent vocabulary and how ranking works.

| Scene job | Usually |
| - | - |
| Exploded or cutaway structure | declarative timeline, SVG, or a 3D scene |
| Motion along a path, easing | declarative timeline or Canvas 2D |
| Equation or notation | SVG or declarative text |
| Quantitative comparison | Canvas 2D or SVG chart |
| Forces, collisions | Canvas 2D or 3D |
| Fields, light, noise per pixel | WebGL shader |
| A look-and-feel reference | design material, not a mounted library |

Prefer original schematics for abstract ideas. Stock footage supplements; it never carries the
explanation, and the video must work if every stock clip were removed.

## Accuracy is planned here

For every scene that will show a quantity, decide **now**:

- which published data the numbers come from (name, URL, the date you read it);
- the exact caption the frame will render (`"Source: Our World in Data, 2024"`);
- what the axis measures, its unit, and its real min/max;
- whether it is linear or log, and — if it cannot start at zero — that it is broken and marked.

A scene may only show a number the project can source. Prefer a sourced figure to an invented
one; drop the number if neither exists and let the design carry the idea. Quote a figure the
source really states: if it says "up to 40%", do not render "40% of people".

## Failure modes

- Scenes summing to 40 seconds; narration then has to be stretched or cut after rendering.
- One giant scene for the whole video: nothing can be re-rendered or repaired selectively.
- Deciding the technology during authoring instead of at the storyboard, which produces a scene
  the engine cannot draw and a catalogue that was never consulted.
