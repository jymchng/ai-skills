---
name: youtube-short
description: "Produce a narrated, subtitled, 9:16 YouTube Short from a topic through an evidence-gated, resumable pipeline: brief, sourced research with claim verification, a reviewed script, a timed storyboard with catalogue-backed scene technology, asset sourcing, a deterministic HTML/CSS/SVG/Canvas/WebGL/React scene engine, a ten-point design review and eight-point scientific-accuracy review per scene, local TTS with aligned subtitles, headless-Chromium frame rendering composed with FFmpeg, video validation and bounded repair. Use when asked to make an educational YouTube Short or vertical video, turn a topic into a short explainer, build an animated explainer, storyboard and render a 1080x1920 video, or audit why a short failed quality or accuracy checks. Not for long-form video, talking-head editing, or a video with no educational claim to source."
compatibility: "Needs a headless browser (CloakBrowser preferred, Playwright Chromium fallback) for frame capture and scene audit, FFmpeg/FFprobe for composition and validation, Node 20+ for the optional React scene path, and a local TTS chain (Kokoro, Piper or espeak-ng) plus faster-whisper for alignment. Python 3.9+ (stdlib only) for scripts/ys.py. Missing tooling is a documented limitation at the phase that needs it, never a silent substitution."
license: MIT
---

# /youtube-short

Turn a topic into a finished 1080×1920, 30 fps, H.264/AAC short with narration and
subtitles — through a pipeline that refuses to advance on promises.

**The rule that shapes everything: a scene is not finished because it renders.** It must carry
a design spec and a scientific-accuracy declaration and survive two fixed reviews before
narration may be written against it. `scripts/ys.py` enforces that, and every phase's artifacts,
on disk.

## Invocation

```
/youtube-short How Quantum Entanglement Works
/youtube-short "Why the sky is blue" --target-seconds 80
/youtube-short <topic> --audit-only          stop after scene validation; render nothing
```

Ask one focused question only if the topic or audience is genuinely ambiguous; otherwise
record the assumption with `ys.py ask … --assumption` and proceed. Resume an interrupted run
with `ys.py status`; never rely on conversation history. All artifacts live in a per-run
directory under `youtube-shorts/`.

## Tooling: `scripts/ys.py`

Run from the workspace root (`python3 <skill>/scripts/ys.py ...`).

| Command | Purpose |
| - | - |
| `ys.py init "TOPIC" [--target-seconds N] [--max-repair-rounds N]` | Create the run directory, its structure and `metadata.json` |
| `ys.py status` | Phase states, the next phase, and what that phase still needs |
| `ys.py paths` | Print the run directory |
| `ys.py gate PHASE` | Verify a phase's artifacts and contracts; records it only when they pass |
| `ys.py review [--json]` | Run the ten-point design and eight-point accuracy reviews over every scene |
| `ys.py select SCENE [--intent I] [--category C] [--technology T] [--limit N]` | Rank the catalogue for one scene and record the shortlist in `storyboard/resource-selection.json` |
| `ys.py check FILE` | Validate one artifact against its contract (`script/script.md`, `deliverable.json`, …) |
| `ys.py verify-frames [DIR] [--expected N]` | Frames are real PNGs, non-empty, and the expected count |
| `ys.py verify-video [FILE]` | FFprobe the MP4 against the locked spec; writes `reports/video-validation.json` |
| `ys.py deliver` | Every required deliverable exists and is non-empty |
| `ys.py ask QUESTION ANSWER [--assumption]` | Record a question and its answer, or an assumption |
| `ys.py fail PHASE --reason TEXT` | Write `reports/phase-failed-<phase>.json` — never stop silently |

`select` is deterministic and reads only the committed catalogue, so the same scene description always yields the same shortlist. Its record is what the design review compares a scene's `catalogue_id` against, which is why `gate storyboard` requires it.

Phases run in fixed order and `gate` refuses out-of-order requests. A phase's gate checks more
than presence: JSON must parse, references must be http(s), claims must carry a verdict and
evidence, the script must fit the word budget, storyboard durations must reach 60 s, audio and
subtitle cues must agree, the render manifest must account for every frame, and the video must be
H.264/AAC with a subtitle stream at 1080×1920.

## Workflow

Read a reference when you reach its phase, not before.

| # | Phase | Do | Gate |
| - | - | - | - |
| 1 | `analyze_topic` | Discipline, audience, 1–8 objectives, the claims this must get right. [references/brief.md](references/brief.md) | `gate analyze_topic` |
| 2 | `research` | Sourced dossier and a references list; never invent a source or statistic. [references/research.md](references/research.md) | `gate research` |
| 3 | `verify_research` | Claim-by-claim verdicts with the evidence that decides each. [references/research.md](references/research.md) | `gate verify_research` |
| 4 | `write_script` | 140–180 spoken words: hook, explanation, insight, close. [references/script.md](references/script.md) | `gate write_script` |
| 5 | `verify_script` | Accuracy, cadence, pronunciation hazards, pacing. [references/script.md](references/script.md) | `gate verify_script` |
| 6 | `storyboard` | Per-scene timing, visuals, and the scene's technology chosen from the catalogue. [references/storyboard.md](references/storyboard.md) | `gate storyboard` |
| 7 | `source_assets` | Stock media with provenance; never fabricate metadata. [references/assets.md](references/assets.md) | `gate source_assets` |
| 8 | `build_engine` | Toolchain checks, the React bundle, and a deterministic probe. [references/engine.md](references/engine.md) | `gate build_engine` |
| 9 | `generate_scenes` | One directory per scene, a design spec, and an accuracy declaration. [references/scenes.md](references/scenes.md) | `gate generate_scenes` |
| 10 | `validate_scenes` | Headless audit plus both reviews; a green audit is not enough. [references/scenes.md](references/scenes.md) | `gate validate_scenes` |
| 11 | `narration` | Local TTS, aligned transcript, SRT and ASS cues. [references/narration.md](references/narration.md) | `gate narration` |
| 12 | `render_compose` | Deterministic frame capture and FFmpeg composition. [references/rendering.md](references/rendering.md) | `gate render_compose` |
| 13 | `validate_video` | Decode, geometry, streams, duration, cue sync. [references/validation.md](references/validation.md) | `gate validate_video` |
| 14 | `repair` | Diagnose, then regenerate only the invalidated stage. [references/repair.md](references/repair.md) | `gate repair` |
| 15 | `deliver` | Delivery manifest, run summary, honest limitations. [references/delivery.md](references/delivery.md) | `gate deliver` |

The scene engine ships in `template/engine/` (`runtime.js`, `design-system.css`,
`scene-template/`, `react/`) and the catalogues in `template/catalogue.json`. Copy them into
`animations/shared/` at run creation, as the original workflow does.

### Locked output spec

1080×1920, 30 fps, H.264 video, AAC audio, a subtitle stream, at least 60 s (target 75, band
65–90). A video that misses any of these is rejected and routed to repair, never delivered.

### Audit-only

Stop after `validate_scenes` (or `validate_video` if asked). Report the brief, the sourced
claims, the script, the storyboard, and both review reports. Do **not** claim a video exists.

## Non-negotiable rules

1. **No invented source, statistic or quotation.** Mark anything unverified as unverified; a
   claim that cannot be sourced is dropped, not softened.
2. **A number on screen needs a source and a scale.** An uncited number is a defect even when it
   is true. Never crop a value axis, fake a zero baseline, or disguise a log axis.
3. **A citation the viewer cannot read is not a citation.** The declared source caption must
   appear on the frame.
4. **A scene must implement its spec.** A declared type size, layer, or surface that the files
   do not show is a failure of the scene, not of the spec.
5. **The technology is chosen, not improvised.** Prefer the catalogue's ranked shortlist; go
   researching only when it reports `needs_research: true`, and record that decision.
6. **Provenance over licence guessing.** Record platform, asset id, source URL, creator and the
   terms the platform published; never invent missing metadata, and never bypass a challenge,
   login or paywall.
7. **Determinism is a requirement.** No `Math.random`, no wall clock, no
   `requestAnimationFrame` timing in a scene: the same timestamp must produce the same pixels.
8. **A failure is recorded, not narrated away.** Write the report, then `ys.py fail`.

## Prohibited

Advancing a phase with a prose "done"; writing narration before scenes pass review; shipping a
scene with placeholder text; a chart with an unlabelled axis; a caption in JSON but not on the
frame; splicing frames from two Chromium builds; substituting a different engine quietly;
declaring delivery with a failing build, missing audio, or a video under 60 s; copying an asset
without recording where it came from.

## Done when

Every gate has passed, `ys.py review` passes for every scene, `verify-video` accepts the file
against the locked spec, `ys.py deliver` is clean, and `logs/run-summary.md` states what was
verified and what remains unverified.

## References

| File | Read at |
| - | - |
| [brief.md](references/brief.md) | Phase 1 |
| [research.md](references/research.md) | Phases 2–3 |
| [script.md](references/script.md) | Phases 4–5 |
| [storyboard.md](references/storyboard.md) | Phase 6 |
| [resources.md](references/resources.md) | Phases 6, 9 |
| [assets.md](references/assets.md) | Phase 7 |
| [engine.md](references/engine.md) | Phase 8 |
| [scenes.md](references/scenes.md) | Phases 9–10 |
| [design-review.md](references/design-review.md) | Phases 9–10, 14 |
| [accuracy-review.md](references/accuracy-review.md) | Phases 9–10, 14 |
| [narration.md](references/narration.md) | Phase 11 |
| [rendering.md](references/rendering.md) | Phase 12 |
| [validation.md](references/validation.md) | Phase 13 |
| [repair.md](references/repair.md) | Phase 14 |
| [delivery.md](references/delivery.md) | Phase 15 |
