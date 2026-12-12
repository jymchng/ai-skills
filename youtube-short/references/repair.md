# Repair

Repair regenerates **only the invalidated stage**. It is bounded by `--max-repair-rounds`
(default 4), and the budget is counted by `ys.py gate repair`.

## Choose exactly one route

| Diagnosis | Route | Regenerates |
| - | - | - |
| Only the final composition is wrong (music bed, loudness, subtitle burn, transitions) | `repair_recompose` | the MP4 |
| Frames or scene output must change, but the scene source is fine | `repair_rerender` | frames + clip |
| Scene source must change (layout, a wrong number, an unlabelled axis) | `repair_regenerate_scenes` | the scene, its spec, its declaration |
| The narration or the script itself is wrong | `repair_restart_from_script` | script → narration → render |
| The blocker cannot be fixed | `repair_escalate` | nothing; the run ends failed |

Write `reports/repair-<round>.json`:

```json
{
  "round": 1,
  "diagnosis": "scene-003's y-axis starts at 40 while claiming a zero baseline",
  "route": "repair_regenerate_scenes",
  "checks_failed": ["scale_is_not_misleading"],
  "action": "redraw the axis from zero and re-render scene-003 only"
}
```

## Rules

- Name the failing check and the scene. "Something was off" is not a diagnosis.
- Prefer the narrowest route that fixes the cause. A re-render cannot fix a dishonest axis, and a
  recompose cannot fix a broken scene.
- After regenerating a scene, **re-run both reviews** before re-rendering: a scene that changed
  during repair must not slip past a review that already passed.
- The scene rounds and the repair rounds share one bounded budget, so a repair cannot extend a
  retry cycle indefinitely.
- When the route is `repair_escalate`, write the run summary with the blocker and stop. An
  escalated run is a legitimate terminal outcome; a false delivery is not.

## Gates

```bash
python3 <skill>/scripts/ys.py gate repair        # needs reports/repair-<round>.json
python3 <skill>/scripts/ys.py status              # repair rounds used / allowed
```

## Failure modes

- Restarting from the script because the music was too loud.
- Re-rendering the same bad scene three times without changing it. The second attempt should
  have read the review message.
- Escalating before the narrow routes were tried; the budget is small but it is not zero.
