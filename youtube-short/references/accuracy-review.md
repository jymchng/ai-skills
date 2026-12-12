# The eight-point scientific-accuracy review

The design review asks whether a scene is *worth* showing. This one asks the question that
decides whether the short teaches a falsehood: **does the science hold up?**

`scripts/accuracy.py` turns `rendering/scene-accuracy.json` plus the scene's files into a fixed
eight-point review, and writes `reports/scene-accuracy.json`. It reads only files inside the run
directory.

| # | Point | What it decides |
| - | - | - |
| 1 | `quantities_are_declared` | A scene that draws a quantity declares it |
| 2 | `declaration_is_complete` | The declaration carries every required field and no invented one |
| 3 | `data_source_is_cited_on_screen` | The frame shows the source the numbers come from |
| 4 | `scale_is_declared` | The scale names its kind, its axes and their units |
| 5 | `axes_are_labelled` | Every axis carries a visible label, in the file and on the frame |
| 6 | `scale_is_not_misleading` | No truncated range, fake zero baseline or disguised log axis |
| 7 | `statistics_are_cited` | Every number on screen is declared and traces to the source |
| 8 | `matches_the_design_spec` | The accuracy claim agrees with the scene's design spec |

## The failure modes this exists for

They are the ones no other gate can see, because they render perfectly:

- an axis labelled in JSON but not on the frame;
- a "Source: …" caption the page never draws;
- a statistic the declaration forgot;
- a y-axis that claims a zero baseline while starting at 40;
- a log axis disguised as linear;
- a number a Canvas scene paints with `fillText("66%")` that nothing declares.

Every one is `critical`, so it cannot be scrolled past as a warning.

## The declaration

```json
{
  "scene-004": {
    "scene_id": "scene-004",
    "quantitative": true,
    "note": "Bars of global temperature anomaly by decade.",
    "data_source": {
      "name": "NASA GISS",
      "url": "https://data.giss.nasa.gov/gistemp/",
      "retrieved": "2026-02-14",
      "caption": "Source: NASA GISS, 2025"
    },
    "scale": {
      "kind": "linear",
      "axes": [
        {"axis": "y", "type": "numeric", "label": "Anomaly (°C)", "unit": "°C",
         "min": -0.5, "max": 1.5, "zero_baseline": true, "break": false}
      ]
    },
    "statistics": [
      {"text": "+1.28 °C", "value": 1.28, "unit": "°C", "source": "NASA GISS"}
    ]
  }
}
```

"Visible text" means what the viewer reads — including strings a Canvas 2D or SVG scene draws
with `fillText`/`textContent`, not only the markup. Nothing counts as a source unless the frame
shows it: `data_source.caption` must appear in the scene's own HTML.

## Cropped axes

If a value axis cannot start at zero, say so and show it:

```json
{"axis": "y", "type": "numeric", "label": "GDP (USD tn)", "unit": "USD tn",
 "min": 20, "max": 28, "zero_baseline": false, "break": true}
```

…and draw a visible break marker on the frame. Claiming `zero_baseline: true` while starting at
40 is the classic dishonest chart; the review catches it. A log axis declares `"kind": "log"`
and is labelled as one.

## Quoting the source honestly

Render what the source says. If it says "up to 40%", the statistic text is "up to 40%", not
"40% of people". If two sources disagree, cite both or drop the number. A true number presented
with the wrong framing is still a falsehood.

## Reviewing

```bash
python3 <skill>/scripts/ys.py review
python3 <skill>/scripts/ys.py gate validate_scenes
```

A quantitative declaration without a matching on-screen caption fails point 3; a number in the
HTML without a matching statistic fails point 7; a spec that calls the scene quantitative while
the declaration says otherwise fails point 8.
