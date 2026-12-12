# Delivery

Assemble the delivery manifest, write the run summary, and state what was and was not verified.

## `deliverable.json`

```json
{
  "video": "composition/final.mp4",
  "duration": 76.2,
  "spec": {"width": 1080, "height": 1920, "fps": 30, "codec": "h264/aac"},
  "summary": "A 76-second vertical short explaining what entanglement is and why it cannot send a message.",
  "artifacts": {
    "script": "script/script.md",
    "storyboard": "storyboard/storyboard.json",
    "asset_manifest": "stock/asset-manifest.json",
    "quality_control": "reports/quality-control.json"
  },
  "limitations": [
    "Stock footage came from two platforms; attribution strings are in the asset manifest.",
    "The audio was aligned with faster-whisper and spot-checked, not frame-audited."
  ]
}
```

`video` resolves inside the run directory. `summary` is required. `limitations` is a list, and it
is the honest part of the document.

## `logs/run-summary.md`

A readable account for the operator:

- the topic, the angle, the audience;
- what each phase produced, with the evidence that matters (claims verified, review points
  passed, video probe results);
- **which results came from mocked tests and which from the real end-to-end run**;
- every documented external limitation;
- anything a later run should know.

## The delivery gate

```bash
python3 <skill>/scripts/ys.py deliver
python3 <skill>/scripts/ys.py gate deliver
```

`deliver` requires every artifact the workflow promises — `metadata.json`, the research files,
the script, the storyboard, the asset manifest, the narration and both subtitle files, the render
manifest, the MP4, and both the video-validation and quality-control reports — each present and
non-empty, plus a deliverable naming an existing video.

## What "done" means

Every gate passed, both reviews green for every scene, `verify-video` clean, delivery complete,
and the summary honest about what was not verified. Nothing more, and nothing less.

## Failure modes

- A delivery manifest that lists artifacts which do not exist.
- Claiming an accessibility or accuracy property that no check performed.
- Omitting the limitation that explains a compromise the viewer can see.
