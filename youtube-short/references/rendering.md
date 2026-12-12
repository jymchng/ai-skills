# Rendering and composition

## Frame capture

The renderer is deterministic, resumable and hash-addressed.

- The page loads over `file://` at 1080×1920. `page.set_content` is never used; Chromium is
  launched with `--allow-file-access-from-files` so a bundled ES module can load at all.
- It waits for fonts, images and `window.__sceneReady` (30 s ceiling per stage), calls
  `window.__sceneSeek(t)` with `t = index / 30`, and only then screenshots `#scene` with
  `animations="disabled"`.
- Frames are reused only when the scene signature **and** the engine stamp still match, so a
  changed scene or a changed engine re-renders.
- Re-render only scenes whose hash changed.

**CloakBrowser is the primary engine.** The renderer launches it through
`cloakbrowser.launch_context_async` and falls back to Playwright Chromium only when CloakBrowser
cannot be imported or cannot launch — never to silence a launch problem. The manifest records the
engine name, version, Chromium path, whether it was primary and any fallback reason, and each
scene stamps its own `.engine.json`. **Frames must never be spliced between two Chromium builds.**

## Composition

FFmpeg, in this order:

1. Frames → per-scene clips at 30 fps.
2. Concat with the storyboard's transitions.
3. Mix narration with the music bed (if any) and normalise loudness (`loudnorm=I=-16:TP=-1.5`).
4. Burn the styled ASS subtitles; mux the SRT as a soft subtitle stream.
5. Write H.264 video + AAC audio at 1080×1920, 30 fps.

Write `rendering/render-manifest.json`:

```json
{
  "engine": {"name": "cloakbrowser", "version": "1.4", "primary": true},
  "scenes": [
    {"id": "scene-001", "frames": 240, "expected_frames": 240,
     "duration": 8, "signature": "<hash>"}
  ]
}
```

## Checking the media

```bash
python3 <skill>/scripts/ys.py verify-frames --expected 240   # real PNGs, right count
python3 <skill>/scripts/ys.py gate render_compose            # manifest accounts for every frame
python3 <skill>/scripts/ys.py verify-video                   # ffprobe against the locked spec
```

`verify-video` writes `reports/video-validation.json` and fails on: missing video/audio/subtitle
stream, a codec other than H.264/AAC, a size other than 1080×1920, a frame rate other than 30,
or a duration under 60 s.

## Failure modes

- Splicing frames from two engine versions because the first run fell back.
- A manifest that reports "expected" frames equal to "rendered" because both are computed from the
  same wrong duration.
- Reusing cached frames after a scene edit: the signature must include the scene's files.
- Burning subtitles into the safe area of the diagram.
