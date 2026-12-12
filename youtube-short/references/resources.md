# The resource catalogue and scene selection

`template/catalogue.json` is a committed, versioned record of 24 animation and design resources.
It exists so a scene's technology is **chosen from what is already known** rather than
re-discovered on every production.

## What an entry records

Fourteen capability fields (`name`, `website`, `docs_url`, `category`, `technologies`,
`capabilities`, `react_compatibility`, `js_ts_compatibility`, `installation`,
`api_availability`, `programmatic_access`, `asset_download`, `chromium_renderable`, `examples`)
and seven addressing fields (`id`, `tier`, `access_model`, `automation_status`, `cost_model`,
`verified_at`, `evidence`).

Tiers mean "what is this for", not "how good is it":

| Tier | Role |
| - | - |
| 1 | animation implementation |
| 2 | visual assets |
| 3 | design inspiration |

Categories are a closed set of thirteen (react-animation, js-animation, css-animation,
svg-animation, canvas-animation, webgl-shader, three-d, scientific-visualisation,
data-visualisation, inspiration-gallery, component-library, image-illustration,
typography-design).

Usage terms are deliberately not a field: an entry's terms are the terms published on the
`website` and `docs_url` it records. Reading them is the operator's decision, not a validator's
verdict.

## Intents

Ranking is driven by one of eight pedagogical intents, so wording never decides technology:

| Intent | For a scene that… |
| - | - |
| `explain-structure` | explodes or cuts away the parts and shows how they fit |
| `explain-motion` | moves a thing along a path with easing and timing made visible |
| `explain-equation` | sets mathematical notation accurately |
| `explain-quantity` | compares numbers with honest axes and scales |
| `explain-physics` | shows forces, collisions and constrained bodies |
| `explain-field` | renders continuous fields, noise and light per pixel |
| `explain-sequence` | walks a process through ordered steps |
| `set-look-and-feel` | draws on design material rather than a mounted library |

## Selecting

For each scene, run the selector with its id, intent and any hard requirements, then treat the
top candidates as the default:

```bash
python3 <skill>/scripts/ys.py select scene-003 --intent explain-field \
  --category webgl-shader --technology WebGL --limit 3
```

It is pure and deterministic: no clock, no randomness, no network, and entries are sorted by id
before ranking, so the same brief against the same catalogue gives byte-identical output. Every
candidate carries its integer score and the reasons that produced it, and every rejection is
counted against the filter that rejected it.

The command records the result in `storyboard/resource-selection.json`, merging one entry per
scene:

```json
{
  "scenes": {
    "scene-003": {
      "scene_id": "scene-003",
      "considered": 24,
      "ranked": [{"id": "paper-shaders", "score": 120, "reasons": ["…"]}],
      "rejections": {"category mismatch": 21},
      "needs_research": false,
      "reason": "1 of 24 catalogue entries satisfy the brief"
    }
  }
}
```

`gate storyboard` requires a shortlist for every storyboard scene, because the design review's
technology point compares the scene's `catalogue_id` against it. Record the choice and its reason
in the storyboard too, so a later run can see **why** a technology was picked.

## When the catalogue is not enough

`needs_research` is raised only when nothing satisfies the brief. That is not a hint to browse
around; it means the catalogue cannot draw this scene and you must find something that can. When
it happens:

1. Record the decision and the reason in the storyboard.
2. Verify any new resource's real capabilities before relying on them — do not claim an
   automated path a site does not publish.
3. Prefer the shared design system when a bespoke library earns nothing.

## Re-verifying the catalogue

Run the catalogue audit at the start of `research`. Each entry's `website`, `docs_url` and any
claimed API endpoint is fetched; a site that stopped answering is a critical finding, and npm
packages are probed for their published version. When the network is unavailable the audit
reports `degraded: true` and the committed snapshot stays authoritative, so a run never depends
on a website being up. Read the result honestly: when it is degraded, say so, rather than
implying the sites were just checked.

Nothing about usage terms is fetched, compared or reported.
