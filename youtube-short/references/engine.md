# The engine and toolchain

Phase 8 makes the toolchain ready and **proves** it, idempotently. Nothing is assumed to work
because it is installed.

## Check, and record

- `ffmpeg` and `ffprobe` exist.
- A headless browser exists: **CloakBrowser is the primary engine**; Playwright Chromium is the
  documented fallback. Record which one is in use and why. An engine swap is never silent.
- A local TTS chain exists (Kokoro, then Piper, then espeak-ng) and an alignment backend
  (faster-whisper).
- The engine, component, renderer, composer and stock modules import.
- Render one probe scene twice at the same timestamp and require **byte-identical output**. A
  renderer that is not deterministic cannot produce a resumable video.

Write `reports/engine-report.json`:

```json
{
  "checks": [
    {"name": "ffmpeg", "version": "6.1", "ok": true},
    {"name": "cloakbrowser", "version": "1.4", "ok": true},
    {"name": "probe-deterministic", "ok": true}
  ],
  "fallback_reason": null,
  "limitations": []
}
```

A failing check or a recorded `fallback_reason` is a phase problem, not a warning to scroll past.

## The React path

Only scenes that need React, Three.js, React Three Fiber or a WebGL component mount the shared
bundle. Copy nothing per scene.

1. Build the bundle from `template/engine/react` with `npm ci` and `vite build` into the run's
   `build/cache/<key>/`, keyed on the lockfile hash, the project digest and the node/npm versions,
   so a resumed run does not reinstall.
2. Write `react-manifest.json`: cache key, toolchain versions, the commands run, and the sha256 of
   every output.
3. **Refuse a bundle that still contains `process.env` or `require(`.** They import fine in Node
   and throw immediately in a browser — that is exactly how a "successful" build once shipped an
   unloadable scene.
4. Publish to `animations/shared/build/scene.bundle.js`.
5. Probe it: copy the React template into the run, open it twice in the real engine, and require
   a WebGL canvas at 1080×1920, byte-identical PNGs for the same timestamp, and different PNGs
   for different timestamps. Write `rendering/react-probe.json`.

## The shared engine

`template/engine/` is copied into `animations/shared/` at run creation:

```
animations/shared/
  js/runtime.js            # defineScene, __sceneSeek, __sceneReady, surfaces
  css/design-system.css    # tokens, type scale, layers
  components/              # shared visual components
  scene-template/          # the declarative template to copy per scene
  build/scene.bundle.js    # produced by the React build
```

The copy is idempotent: a resumed run reuses the engine it already has.

## Gate

```bash
python3 <skill>/scripts/ys.py gate build_engine
```

## Failure modes

- Reporting "engine ready" without the deterministic probe.
- Silently falling back from CloakBrowser because it failed to launch, then blaming the render.
- Adding a second React copy to a scene instead of importing the bundle.
- Hand-editing the built bundle to "fix" it rather than fixing the source.
