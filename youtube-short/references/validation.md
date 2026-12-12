# Video validation

The final gate before delivery. Interpret `reports/video-validation.json` and add your own
judgement.

## The locked spec

| Property | Required |
| - | - |
| Size | 1080 × 1920 |
| Frame rate | 30 fps |
| Video codec | H.264 |
| Audio codec | AAC |
| Subtitles | a subtitle stream present (and the ASS burned in) |
| Duration | ≥ 60 s (65–90 target) |
| Decode | a clean full decode, no errors |

`verify-video` checks all of these with ffprobe:

```bash
python3 <skill>/scripts/ys.py verify-video
```

## What a machine cannot see

Add your own judgement and record it in `reports/quality-control.json`:

```json
{
  "ok": true,
  "checks": [
    {"name": "duration", "ok": true, "detail": "76.2s"},
    {"name": "geometry", "ok": true},
    {"name": "streams", "ok": true},
    {"name": "black frames", "ok": true},
    {"name": "audio sync", "ok": true},
    {"name": "no abrupt cuts", "ok": true}
  ]
}
```

- Black or frozen frames where a scene should be animating.
- Excessive silence, or audio that cuts abruptly.
- Cues out of sync with the voice.
- A caption or axis that is present but illegible at 1080×1920.
- A scene whose motion finishes long before its narration.

`gate validate_video` requires `ok: true` and no failing check.

## Approve or reject

- `video_validated` when every check passes: the run moves to repair (if a repair receipt exists)
  or to delivery.
- `video_rejected` when a check fails: the run enters repair.

Never approve a video with a failing check because re-rendering is slow. A failing video must
never be marked complete, and the repair phase exists to make re-rendering bounded.
