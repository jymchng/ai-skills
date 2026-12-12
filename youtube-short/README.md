# youtube-short

An agent skill that produces a narrated, subtitled 1080×1920 YouTube Short from a topic — through
a pipeline where a scene is not finished because it renders, but because it passes a design and a
scientific-accuracy review.

## Use

```
/youtube-short How Quantum Entanglement Works
/youtube-short "Why the sky is blue" --target-seconds 80
```

Install by placing this directory where your agent loads skills (for Claude Code,
`~/.claude/skills/youtube-short/` or a project's `.claude/skills/youtube-short/`).

## What it does

Fifteen ordered phases, each leaving artifacts in a per-run directory so a production resumes
from disk and can be audited afterwards:

| Phase | Produces |
| - | - |
| `analyze_topic` | The brief: audience, objectives, claims, misconceptions |
| `research` / `verify_research` | A sourced dossier and a claim-by-claim verdict ledger |
| `write_script` / `verify_script` | 140–180 spoken words, reviewed for accuracy and pacing |
| `storyboard` | Timed scenes with catalogue-backed technology choices |
| `source_assets` | Stock media with provenance |
| `build_engine` | Toolchain checks, the React bundle, a deterministic probe |
| `generate_scenes` / `validate_scenes` | Scene code, a design spec, an accuracy declaration, and both reviews |
| `narration` | Local TTS, aligned transcript, SRT and ASS subtitles |
| `render_compose` | Deterministic Chromium frames, FFmpeg composition |
| `validate_video` | FFprobe against the locked 1080×1920 / 30 fps / H.264+AAC / ≥ 60 s spec |
| `repair` | Narrow, bounded regeneration of only the invalidated stage |
| `deliver` | The delivery manifest and run summary |

`scripts/ys.py` scaffolds the run, enforces phase order, guards each phase's artifacts (present,
non-empty, JSON parses, contracts met), ranks the resource catalogue per scene, and runs two real
review engines ported from the original workflow:

- **Ten-point design review** — spec completeness, teachable claim, catalogue-justified
  technology, composition and layers, type sizes actually applied, motion coverage, palette
  provenance, real WCAG AA contrast, accuracy accountability, and file/hash/surface evidence.
- **Eight-point accuracy review** — declared quantities, complete declarations, on-screen source
  citation, declared scale, labelled axes, no misleading truncated or log-disguised axis, every
  on-screen statistic cited, and agreement with the design spec.

## Contents

| Path | Purpose |
| - | - |
| `SKILL.md` | Agent-facing workflow, rules, locked spec |
| `references/` | 15 stage references from brief to delivery |
| `template/engine/` | The real scene runtime, design-system tokens, scene templates and React entry |
| `template/catalogue.json` | The 24-entry animation-resource catalogue |
| `scripts/ys.py` | Phase engine, artifact guard, media verification |
| `scripts/scene_design.py` | Ten-point design review |
| `scripts/accuracy.py` | Eight-point accuracy review |
| `scripts/catalogue.py` | Catalogue reader and category/tier vocabulary |
| `scripts/selector.py` | Deterministic catalogue ranker for a scene brief |
| `scripts/validate_skill.py` | Validates this skill's own structure |
| `tests/` | Proof the gates and both reviews can fail — and pass |

## Validate

```bash
python3 youtube-short/scripts/validate_skill.py
python3 -m pytest youtube-short/tests -q
```

## Limitations

- It cannot install a browser, FFmpeg, Node or a TTS engine for you. Missing tooling is reported
  at the phase that needs it, never substituted silently.
- The full production run needs a headless browser and FFmpeg; the tests prove the phase engine
  and both reviews, and check a real MP4 with ffprobe when FFmpeg is available.
- The catalogue describes third-party resources; their current availability and terms are the
  operator's to check, and the audit reports a site that stopped answering.
- Generated narration quality depends on the local TTS chain available; there is no paid API
  fallback by design.
