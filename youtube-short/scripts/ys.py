#!/usr/bin/env python3
"""Run-directory engine for the /youtube-short skill.

Standard library only. It turns the make_youtube_short workflow's phase graph, its
per-phase artifact guard and its two scene reviews (ten-point design, eight-point
accuracy) into commands the agent must satisfy on disk, so a production run is
resumable and a phase cannot advance on prose:

    ys.py init "How Quantum Entanglement Works" [--topic T] [--target-seconds 75]
    ys.py status                       phase states, next action
    ys.py paths                        the run directory and its structure
    ys.py gate PHASE                   verify the phase's artifacts; record only on success
    ys.py review [--json]              run both scene reviews over the run
    ys.py check FILE                   validate one JSON artifact against its contract
    ys.py verify-frames DIR            check a frames directory is complete and decodable
    ys.py verify-video FILE            ffprobe the MP4 against the locked spec
    ys.py deliver                      verify every deliverable exists and is non-empty
    ys.py fail PHASE --reason TEXT     record a FAILED receipt (never a silent stop)

Exit status: 0 success, 1 a check failed, 2 the request was refused or misused.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
DEFAULT_ARTIFACTS = "artifacts/youtube-short"
DEFAULT_OUTPUT_ROOT = "youtube-shorts"
MAX_ATTEMPTS = 3
FPS = 30
WIDTH = 1080
HEIGHT = 1920
MIN_SECONDS = 60.0
TARGET_SECONDS = 75.0

#: Canonical phase order, exactly the workflow's fifteen phases.
PHASE_ORDER: tuple[str, ...] = (
    "analyze_topic",
    "research",
    "verify_research",
    "write_script",
    "verify_script",
    "storyboard",
    "source_assets",
    "build_engine",
    "generate_scenes",
    "validate_scenes",
    "narration",
    "render_compose",
    "validate_video",
    "repair",
    "deliver",
)

#: What each phase must have written before its gate may pass. The lists are the
#: workflow's own `_PHASE_ARTIFACTS`, unchanged; the guard exists because a phase
#: whose transition tool fires without these advances on promises.
PHASE_ARTIFACTS: dict[str, tuple[str, ...]] = {
    "analyze_topic": ("metadata.json", "research/brief.json"),
    "research": ("research/research.md", "research/references.json"),
    "verify_research": ("research/claim-verification.json",),
    "write_script": ("script/script.md",),
    "verify_script": ("script/script-review.json",),
    "storyboard": ("storyboard/storyboard.json", "storyboard/storyboard.md"),
    "source_assets": ("stock/asset-manifest.json",),
    "build_engine": ("reports/engine-report.json",),
    "generate_scenes": ("rendering/scene-manifest.json", "rendering/scene-design.json"),
    "validate_scenes": ("reports/scene-validation.json",),
    "narration": (
        "narration/narration.wav",
        "narration/transcript.txt",
        "subtitles/subtitles.srt",
        "subtitles/subtitles.ass",
    ),
    "render_compose": ("rendering/render-manifest.json", "composition/final.mp4"),
    "validate_video": ("reports/quality-control.json",),
    # The repair receipt is named after its round, so it is the one glob.
    "repair": ("reports/repair-*.json",),
    "deliver": ("deliverable.json", "logs/run-summary.md"),
}

#: Every artifact the delivery gate requires, all run-relative.
REQUIRED_DELIVERABLES: tuple[str, ...] = (
    "metadata.json",
    "deliverable.json",
    "research/research.md",
    "research/references.json",
    "research/claim-verification.json",
    "script/script.md",
    "storyboard/storyboard.json",
    "stock/asset-manifest.json",
    "narration/narration.wav",
    "narration/transcript.txt",
    "subtitles/subtitles.srt",
    "subtitles/subtitles.ass",
    "rendering/render-manifest.json",
    "composition/final.mp4",
    "reports/video-validation.json",
    "reports/quality-control.json",
)

#: The run-directory structure the workflow creates.
RUN_SUBDIRS: tuple[str, ...] = (
    "research",
    "script",
    "storyboard",
    "animations/shared/css",
    "animations/shared/js",
    "animations/shared/components",
    "animations/shared/assets",
    "animations/shared/build",
    "build",
    "stock/videos",
    "stock/images",
    "stock/thumbnails",
    "narration",
    "subtitles",
    "rendering/frames",
    "rendering/scenes",
    "composition",
    "reports",
    "logs",
    "checkpoints",
)

QUESTION_MARKERS = ("?", "ambiguous", "unclear", "unspecified")


class Refused(Exception):
    """The request breaks a workflow rule (exit status 2)."""


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def slugify(text: str, limit: int = 48) -> str:
    """Deterministic lowercase ASCII slug for a topic."""
    lowered = re.sub(r"[^a-z0-9]+", "-", (text or "").strip().lower()).strip("-")
    if not lowered:
        return "topic"
    if len(lowered) > limit:
        trimmed = lowered[:limit]
        if "-" in trimmed:
            trimmed = trimmed.rsplit("-", 1)[0]
        lowered = trimmed.rstrip("-") or "topic"
    return lowered


def read_json(path: Path) -> object:
    return json.loads(path.read_text(encoding="utf-8"))


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


# --------------------------------------------------------------------------- #
# Path safety: every run-relative path resolves inside the run directory
# --------------------------------------------------------------------------- #


def resolve_in_run_dir(run_dir: Path, relative: str) -> Path:
    """Resolve *relative* inside *run_dir*, refusing escapes.

    Absolute paths, ``..`` traversal, NUL bytes and symlink escapes are refused
    rather than resolved, exactly as the workflow's ``_resolve_in_run_dir`` does.
    """
    if "\x00" in relative:
        raise ValueError("path contains a NUL byte")
    candidate = Path(relative)
    if candidate.is_absolute():
        raise ValueError(f"{relative!r} is absolute")
    root = run_dir.resolve()
    target = (root / candidate).resolve()
    if target != root and root not in target.parents:
        raise ValueError(f"{relative!r} escapes the run directory")
    return target


# --------------------------------------------------------------------------- #
# Run state
# --------------------------------------------------------------------------- #


class Run:
    def __init__(self, root: Path, artifacts: str) -> None:
        self.root = root.resolve()
        self.rel = artifacts.strip("/")
        self.state_path = self.root / self.rel / "state.json"

    def exists(self) -> bool:
        return self.state_path.is_file()

    def load(self) -> dict:
        if not self.exists():
            raise Refused(f"no run at {self.state_path}; start with `ys.py init`")
        return json.loads(self.state_path.read_text(encoding="utf-8"))

    def save(self, state: dict) -> None:
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        self.state_path.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n")

    def run_dir(self, state: dict) -> Path:
        return (self.root / state["run_dir"]).resolve() if state.get("run_dir") else self.root


# --------------------------------------------------------------------------- #
# Artifact guard
# --------------------------------------------------------------------------- #


def artifact_gaps(run_dir: Path, required: tuple[str, ...]) -> list[str]:
    """Return one line per required artifact that is missing, empty or unparseable."""
    gaps: list[str] = []
    for relative in required:
        try:
            if "*" in relative:
                pattern = Path(relative)
                directory = resolve_in_run_dir(run_dir, str(pattern.parent))
                if not directory.is_dir() or not any(
                    path.is_file() for path in directory.glob(pattern.name)
                ):
                    gaps.append(f"{relative} (no matching file)")
                continue
            path = resolve_in_run_dir(run_dir, relative)
        except ValueError as exc:
            gaps.append(f"{relative} (refused: {exc})")
            continue
        if not path.is_file():
            gaps.append(f"{relative} (missing)")
            continue
        try:
            if path.stat().st_size <= 0:
                gaps.append(f"{relative} (empty)")
                continue
            if path.suffix.lower() == ".json":
                json.loads(path.read_text(encoding="utf-8"))
        except OSError as exc:
            gaps.append(f"{relative} (unreadable: {exc})")
        except ValueError as exc:
            gaps.append(f"{relative} (not valid JSON: {exc})")
    return gaps


# --------------------------------------------------------------------------- #
# Extra checks beyond mere presence, per phase
# --------------------------------------------------------------------------- #


def check_topic_brief(run_dir: Path) -> list[str]:
    path = resolve_in_run_dir(run_dir, "research/brief.json")
    try:
        brief = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"research/brief.json is unreadable: {exc}"]
    if not isinstance(brief, dict):
        return ["research/brief.json must be a JSON object"]
    problems = []
    for field in ("topic", "audience", "learning_objectives"):
        value = brief.get(field)
        empty = value is None or (isinstance(value, (list, str)) and not value)
        if empty:
            problems.append(f"research/brief.json has no {field!r}")
    objectives = brief.get("learning_objectives")
    if isinstance(objectives, list) and not 1 <= len(objectives) <= 8:
        problems.append("research/brief.json should carry 1-8 learning objectives")
    return problems


def check_references(run_dir: Path) -> list[str]:
    path = resolve_in_run_dir(run_dir, "research/references.json")
    try:
        payload = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"research/references.json is unreadable: {exc}"]
    entries = payload.get("references") if isinstance(payload, dict) else payload
    if not isinstance(entries, list) or not entries:
        return ["research/references.json lists no references"]
    problems = []
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            problems.append(f"references[{index}] is not an object")
            continue
        url = str(entry.get("url", ""))
        if not re.match(r"^https?://", url):
            problems.append(f"references[{index}] has no http(s) url")
        if not str(entry.get("title", "")).strip():
            problems.append(f"references[{index}] has no title")
    return problems


def check_claim_verification(run_dir: Path) -> list[str]:
    path = resolve_in_run_dir(run_dir, "research/claim-verification.json")
    try:
        payload = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"research/claim-verification.json is unreadable: {exc}"]
    entries = payload.get("claims") if isinstance(payload, dict) else payload
    if not isinstance(entries, list) or not entries:
        return ["research/claim-verification.json has no claims"]
    problems = []
    allowed = {"supported", "partially", "unsupported", "partial", "verified", "unverified"}
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            problems.append(f"claims[{index}] is not an object")
            continue
        if not str(entry.get("claim", "")).strip():
            problems.append(f"claims[{index}] states no claim")
        verdict = str(entry.get("verdict", "")).strip().lower()
        if verdict not in allowed:
            problems.append(
                f"claims[{index}] verdict {verdict!r} is not one of {sorted(allowed)}"
            )
        if not str(entry.get("evidence", "")).strip():
            problems.append(f"claims[{index}] cites no evidence")
    return problems


WORD_BUDGET = (120, 210)


def check_script(run_dir: Path, target_seconds: float = TARGET_SECONDS) -> list[str]:
    path = resolve_in_run_dir(run_dir, "script/script.md")
    text = path.read_text(encoding="utf-8")
    spoken = re.sub(r"<!--.*?-->", " ", text, flags=re.S)
    spoken = re.sub(r"^#.*$", " ", spoken, flags=re.M)
    words = len(re.findall(r"\b[\w'-]+\b", spoken))
    low, high = WORD_BUDGET
    problems = []
    if words < low:
        problems.append(f"script has {words} words; at least {low} are needed for {target_seconds:.0f}s")
    elif words > high:
        problems.append(f"script has {words} words; over {high} will overrun the target")
    if re.search(r"(?i)\b(todo|tbd|lorem ipsum|placeholder)\b", spoken):
        problems.append("script still contains placeholder text")
    return problems


def check_script_review(run_dir: Path) -> list[str]:
    path = resolve_in_run_dir(run_dir, "script/script-review.json")
    try:
        review = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"script/script-review.json is unreadable: {exc}"]
    if not isinstance(review, dict):
        return ["script/script-review.json must be an object"]
    verdict = str(review.get("verdict", "")).strip().lower()
    problems = []
    if verdict not in {"approved", "approved_with_notes", "passed"}:
        problems.append(f"script review verdict is {verdict!r}, not approved")
    findings = review.get("findings")
    if not isinstance(findings, list) or not findings:
        problems.append("script review lists no findings")
    for index, item in enumerate(findings if isinstance(findings, list) else []):
        text = str(item.get("finding", item)) if isinstance(item, dict) else str(item)
        severity = str(item.get("severity", "")).lower() if isinstance(item, dict) else ""
        if severity in {"critical", "blocking"} and verdict in {"approved", "passed"}:
            problems.append(f"findings[{index}] is blocking but the script was approved")
        if not text.strip():
            problems.append(f"findings[{index}] is empty")
    return problems


def check_storyboard(run_dir: Path, target_seconds: float = TARGET_SECONDS) -> list[str]:
    path = resolve_in_run_dir(run_dir, "storyboard/storyboard.json")
    try:
        payload = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"storyboard/storyboard.json is unreadable: {exc}"]
    scenes = payload.get("scenes") if isinstance(payload, dict) else payload
    if not isinstance(scenes, list) or not scenes:
        return ["storyboard has no scenes"]
    problems = []
    ids: set[str] = set()
    total = 0.0
    for index, scene in enumerate(scenes):
        label = f"scenes[{index}]"
        if not isinstance(scene, dict):
            problems.append(f"{label} is not an object")
            continue
        scene_id = str(scene.get("id", scene.get("scene_id", ""))).strip()
        if not scene_id:
            problems.append(f"{label} has no id")
        elif scene_id in ids:
            problems.append(f"{label} repeats id {scene_id!r}")
        else:
            ids.add(scene_id)
        duration = scene.get("duration")
        if not isinstance(duration, (int, float)) or isinstance(duration, bool) or duration <= 0:
            problems.append(f"{label} ({scene_id or '?'}) has no positive duration")
        else:
            total += float(duration)
        for field in ("title", "narration", "visual"):
            if not str(scene.get(field, "")).strip():
                problems.append(f"{label} ({scene_id or '?'}) has no {field}")
    if total < MIN_SECONDS:
        problems.append(
            f"scene durations sum to {total:.1f}s; the floor is {MIN_SECONDS:.0f}s"
        )
    return problems


def check_scene_validation(run_dir: Path) -> list[str]:
    path = resolve_in_run_dir(run_dir, "reports/scene-validation.json")
    try:
        payload = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"reports/scene-validation.json is unreadable: {exc}"]
    if not isinstance(payload, dict):
        return ["reports/scene-validation.json must be an object"]
    problems = []
    if payload.get("ok") is False:
        problems.append("scene validation reports ok=false")
    findings = payload.get("findings", [])
    for index, item in enumerate(findings if isinstance(findings, list) else []):
        severity = str(item.get("severity", "")).lower() if isinstance(item, dict) else ""
        if severity == "critical":
            problems.append(
                f"scene validation has a critical finding: "
                f"{str(item.get('message', item))[:120]}"
            )
    return problems


def check_quality_control(run_dir: Path) -> list[str]:
    path = resolve_in_run_dir(run_dir, "reports/quality-control.json")
    try:
        payload = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"reports/quality-control.json is unreadable: {exc}"]
    if not isinstance(payload, dict):
        return ["reports/quality-control.json must be an object"]
    problems = []
    if payload.get("ok") is not True:
        problems.append("quality control did not record ok=true")
    checks = payload.get("checks")
    if not isinstance(checks, list) or not checks:
        problems.append("quality control lists no checks")
        return problems
    failing = [
        str(item.get("name", item.get("check", "?")))
        for item in checks
        if isinstance(item, dict) and item.get("ok") is False
    ]
    if failing:
        problems.append(f"failing quality checks: {', '.join(failing)}")
    return problems


def check_asset_manifest(run_dir: Path, require_assets: bool = True) -> list[str]:
    path = resolve_in_run_dir(run_dir, "stock/asset-manifest.json")
    try:
        payload = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"stock/asset-manifest.json is unreadable: {exc}"]
    assets = payload.get("assets") if isinstance(payload, dict) else payload
    if not isinstance(assets, list):
        return ["stock/asset-manifest.json lists no assets array"]
    problems = []
    for index, asset in enumerate(assets):
        if not isinstance(asset, dict):
            problems.append(f"assets[{index}] is not an object")
            continue
        local = str(asset.get("local_path", "")).strip()
        if not local:
            problems.append(f"assets[{index}] has no local_path")
            continue
        try:
            target = resolve_in_run_dir(run_dir, local)
        except ValueError as exc:
            problems.append(f"assets[{index}] local_path refused: {exc}")
            continue
        if not target.is_file() or target.stat().st_size <= 0:
            problems.append(f"assets[{index}] {local} is missing or empty")
        for field in ("platform", "source_url"):
            if not str(asset.get(field, "")).strip():
                problems.append(f"assets[{index}] has no {field}")
    if require_assets and not assets:
        problems.append("the storyboard needs media but the manifest lists none")
    return problems


def check_engine_report(run_dir: Path) -> list[str]:
    path = resolve_in_run_dir(run_dir, "reports/engine-report.json")
    try:
        payload = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"reports/engine-report.json is unreadable: {exc}"]
    if not isinstance(payload, dict):
        return ["reports/engine-report.json must be an object"]
    problems = []
    checks = payload.get("checks")
    if not isinstance(checks, list) or not checks:
        problems.append("engine report lists no checks")
        return problems
    for item in checks:
        if isinstance(item, dict) and item.get("ok") is False:
            problems.append(f"engine check failed: {item.get('name', '?')}")
    if payload.get("fallback_reason"):
        problems.append(f"engine fell back: {payload['fallback_reason']}")
    return problems


def check_narration(run_dir: Path) -> list[str]:
    problems = []
    wav = resolve_in_run_dir(run_dir, "narration/narration.wav")
    size = wav.stat().st_size
    if size <= 44:
        problems.append("narration.wav is empty (header only)")
    duration = wav_duration(wav)
    if duration is not None and duration < MIN_SECONDS:
        problems.append(f"narration is {duration:.1f}s; the floor is {MIN_SECONDS:.0f}s")
    srt = resolve_in_run_dir(run_dir, "subtitles/subtitles.srt")
    cues = parse_srt(srt.read_text(encoding="utf-8", errors="replace"))
    if not cues:
        problems.append("subtitles.srt has no cues")
    elif duration is not None:
        last_end = max(end for _start, end, _text in cues)
        if last_end > duration + 1.0:
            problems.append(
                f"the last subtitle ends at {last_end:.1f}s but the audio is {duration:.1f}s"
            )
    transcript = resolve_in_run_dir(run_dir, "narration/transcript.txt")
    if not transcript.read_text(encoding="utf-8", errors="replace").strip():
        problems.append("transcript.txt is empty")
    return problems


def check_render_manifest(run_dir: Path) -> list[str]:
    path = resolve_in_run_dir(run_dir, "rendering/render-manifest.json")
    try:
        payload = read_json(path)
    except (OSError, ValueError) as exc:
        return [f"rendering/render-manifest.json is unreadable: {exc}"]
    if not isinstance(payload, dict):
        return ["rendering/render-manifest.json must be an object"]
    problems = []
    engine = payload.get("engine")
    if not isinstance(engine, dict) or not str(engine.get("name", "")).strip():
        problems.append("render manifest records no engine")
    scenes = payload.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        problems.append("render manifest lists no scenes")
        return problems
    for index, scene in enumerate(scenes):
        if not isinstance(scene, dict):
            problems.append(f"scenes[{index}] is not an object")
            continue
        frames = scene.get("frames")
        expected = scene.get("expected_frames")
        if isinstance(frames, int) and isinstance(expected, int) and frames != expected:
            problems.append(
                f"scenes[{index}] rendered {frames} frames, expected {expected}"
            )
    return problems


def check_deliverable(run_dir: Path) -> list[str]:
    gaps = artifact_gaps(run_dir, REQUIRED_DELIVERABLES)
    if gaps:
        return gaps
    path = resolve_in_run_dir(run_dir, "deliverable.json")
    payload = read_json(path)
    if not isinstance(payload, dict):
        return ["deliverable.json must be an object"]
    problems = []
    video = str(payload.get("video", payload.get("final_video", ""))).strip()
    if not video:
        problems.append("deliverable.json names no final video")
    else:
        try:
            target = resolve_in_run_dir(run_dir, video)
            if not target.is_file():
                problems.append(f"deliverable video {video} does not exist")
        except ValueError as exc:
            problems.append(f"deliverable video path refused: {exc}")
    if not str(payload.get("summary", "")).strip():
        problems.append("deliverable.json has no summary")
    if not isinstance(payload.get("limitations", []), list):
        problems.append("deliverable.json limitations must be a list")
    return problems


def check_resource_selection(run_dir: Path) -> list[str]:
    """Every storyboard scene must have a recorded catalogue shortlist.

    The design review's technology point compares a scene's ``catalogue_id``
    against this shortlist, so a storyboard that never ran the selection would
    make that point unanswerable. Recording the shortlist here is what makes the
    choice reviewable later.
    """
    path = run_dir / "storyboard" / "resource-selection.json"
    if not path.is_file():
        return [
            "storyboard/resource-selection.json is missing; run `ys.py select` for each scene "
            "so every technology choice can be reviewed against its shortlist"
        ]
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return [f"storyboard/resource-selection.json is unreadable: {exc}"]
    scenes = payload.get("scenes") if isinstance(payload, dict) else None
    if not isinstance(scenes, dict) or not scenes:
        return ["storyboard/resource-selection.json records no scene shortlists"]
    problems: list[str] = []
    try:
        board = json.loads((run_dir / "storyboard" / "storyboard.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return problems
    entries = board.get("scenes") if isinstance(board, dict) else board
    for scene in entries if isinstance(entries, list) else []:
        if not isinstance(scene, dict):
            continue
        scene_id = str(scene.get("id", scene.get("scene_id", ""))).strip()
        if not scene_id:
            continue
        record = scenes.get(scene_id)
        if not isinstance(record, dict):
            problems.append(f"no resource shortlist recorded for {scene_id}")
            continue
        if not record.get("needs_research") and not record.get("ranked"):
            problems.append(f"{scene_id}'s shortlist is empty but did not ask for research")
    return problems


PHASE_CHECKS = {
    "analyze_topic": lambda run_dir, state: check_topic_brief(run_dir),
    "research": lambda run_dir, state: check_references(run_dir),
    "verify_research": lambda run_dir, state: check_claim_verification(run_dir),
    "write_script": lambda run_dir, state: check_script(run_dir, state.get("target_seconds", TARGET_SECONDS)),
    "verify_script": lambda run_dir, state: check_script_review(run_dir),
    "storyboard": lambda run_dir, state: (
        check_storyboard(run_dir, state.get("target_seconds", TARGET_SECONDS))
        + check_resource_selection(run_dir)
    ),
    "source_assets": lambda run_dir, state: check_asset_manifest(run_dir),
    "build_engine": lambda run_dir, state: check_engine_report(run_dir),
    "validate_scenes": lambda run_dir, state: check_scene_validation(run_dir),
    "narration": lambda run_dir, state: check_narration(run_dir),
    "render_compose": lambda run_dir, state: check_render_manifest(run_dir),
    "validate_video": lambda run_dir, state: check_quality_control(run_dir),
    "deliver": lambda run_dir, state: check_deliverable(run_dir),
}


def run_gate(run: Run, state: dict, phase: str) -> list[str]:
    """Every reason this phase may not advance, in the order a person would read them."""
    run_dir = run.run_dir(state)
    if not run_dir.is_dir():
        return [f"the run directory {run_dir} does not exist"]
    if not (run_dir / "metadata.json").is_file():
        return ["metadata.json is missing; the run identity is not established"]
    problems = artifact_gaps(run_dir, PHASE_ARTIFACTS[phase])
    extra = PHASE_CHECKS.get(phase)
    if extra is not None and not problems:
        problems.extend(extra(run_dir, state))
    if phase in {"generate_scenes", "validate_scenes"}:
        problems.extend(scene_review_problems(run_dir, state))
    return problems


# --------------------------------------------------------------------------- #
# Scene reviews — the two real engines
# --------------------------------------------------------------------------- #


def _import_selection():
    """Import the catalogue selector that ships beside this script."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    try:
        import catalogue  # noqa: F401
        import selector  # noqa: F401
    finally:
        sys.path.pop(0)
    return selector, catalogue


def _import_reviews():
    """Import the review modules that ship beside this script."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    try:
        import accuracy  # noqa: F401
        import scene_design  # noqa: F401
    finally:
        sys.path.pop(0)
    return scene_design, accuracy


def scene_review_problems(run_dir: Path, state: dict) -> list[str]:
    """Run the ten-point design review and the eight-point accuracy review."""
    try:
        scene_design, accuracy = _import_reviews()
    except Exception as exc:  # pragma: no cover - a broken install, not a run defect
        return [f"the scene review modules could not be imported: {exc}"]
    problems: list[str] = []
    design = scene_design.review_run(run_dir)
    if not design.get("ok"):
        failing = [point["name"] for point in design.get("points", []) if not point.get("ok")]
        problems.append(f"scene quality review failed: {', '.join(failing) or 'see report'}")
    accurate = accuracy.review_run(run_dir)
    if not accurate.get("ok"):
        failing = [point["name"] for point in accurate.get("points", []) if not point.get("ok")]
        problems.append(f"scene accuracy review failed: {', '.join(failing) or 'see report'}")
    return problems


# --------------------------------------------------------------------------- #
# Small media helpers (stdlib only)
# --------------------------------------------------------------------------- #


def wav_duration(path: Path) -> float | None:
    """Duration of a RIFF/WAVE file, or None when it cannot be read."""
    try:
        import wave

        with wave.open(str(path), "rb") as handle:
            frames = handle.getnframes()
            rate = handle.getframerate() or 1
            return frames / rate
    except (OSError, EOFError, wave.Error):  # type: ignore[union-attr]
        return None


def parse_srt(text: str) -> list[tuple[float, float, str]]:
    """Parse SRT cues into (start, end, text) seconds."""
    cues: list[tuple[float, float, str]] = []
    for block in re.split(r"\n\s*\n", text.strip()):
        lines = [line for line in block.splitlines() if line.strip()]
        if len(lines) < 2:
            continue
        for index, line in enumerate(lines):
            match = re.match(
                r"(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)", line
            )
            if match is None:
                continue
            h1, m1, s1, ms1, h2, m2, s2, ms2 = (int(group) for group in match.groups())
            start = h1 * 3600 + m1 * 60 + s1 + ms1 / 1000
            end = h2 * 3600 + m2 * 60 + s2 + ms2 / 1000
            body = " ".join(lines[index + 1 :]).strip()
            cues.append((start, end, body))
            break
    return cues


def verify_video(path: Path, target_seconds: float = TARGET_SECONDS) -> tuple[list[str], dict]:
    """ffprobe the MP4 against the locked spec, if ffprobe is available."""
    probe = shutil.which("ffprobe")
    if probe is None:
        return (["ffprobe is not installed, so the video cannot be verified"], {})
    try:
        output = subprocess.run(
            [probe, "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
            capture_output=True, text=True, timeout=120, check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return ([f"ffprobe could not read {path}: {exc}"], {})
    if output.returncode != 0:
        return ([f"ffprobe failed: {output.stderr.strip()[:200]}"], {})
    data = json.loads(output.stdout or "{}")
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    subtitle = next((s for s in streams if s.get("codec_type") == "subtitle"), None)
    problems = []
    if video is None:
        problems.append("the file has no video stream")
    else:
        if video.get("codec_name") != "h264":
            problems.append(f"video codec is {video.get('codec_name')!r}, expected h264")
        if (video.get("width"), video.get("height")) != (WIDTH, HEIGHT):
            problems.append(
                f"video is {video.get('width')}x{video.get('height')}, expected {WIDTH}x{HEIGHT}"
            )
        if video.get("avg_frame_rate") not in {"30/1"}:
            problems.append(f"frame rate is {video.get('avg_frame_rate')}, expected 30/1")
    if audio is None:
        problems.append("the file has no audio stream")
    elif audio.get("codec_name") != "aac":
        problems.append(f"audio codec is {audio.get('codec_name')!r}, expected aac")
    if subtitle is None:
        problems.append("the file has no subtitle stream")
    duration = float(data.get("format", {}).get("duration", 0) or 0)
    if duration < MIN_SECONDS:
        problems.append(f"duration is {duration:.1f}s; the floor is {MIN_SECONDS:.0f}s")
    return problems, {"duration": duration, "streams": len(streams)}


# --------------------------------------------------------------------------- #
# Commands
# --------------------------------------------------------------------------- #


def cmd_init(run: Run, args: argparse.Namespace) -> int:
    if run.exists() and not args.force:
        raise Refused(
            f"{run.state_path} already holds a run; resume it with `ys.py status` "
            "(or pass --force to start a new run directory)"
        )
    intent = " ".join(args.request).strip()
    if not intent:
        raise Refused("give the topic: `ys.py init \"How Quantum Entanglement Works\"`")
    topic = (args.topic or intent).strip()
    slug = slugify(topic)
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")
    run_id = os.urandom(4).hex()
    run_rel = f"{args.output_root.strip('/')}/{slug}-{stamp}-{run_id}"
    run_dir = run.root / run_rel
    run_dir.mkdir(parents=True, exist_ok=True)
    for sub in RUN_SUBDIRS:
        (run_dir / sub).mkdir(parents=True, exist_ok=True)
    metadata = {
        "run_id": run_id,
        "topic": topic,
        "intent": intent,
        "slug": slug,
        "created": now(),
        "spec": {"width": WIDTH, "height": HEIGHT, "fps": FPS,
                 "codec": "h264/aac", "min_seconds": MIN_SECONDS,
                 "target_seconds": args.target_seconds},
    }
    (run_dir / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")
    state = {
        "version": 1,
        "run_id": run_id,
        "run_dir": run_rel,
        "topic": topic,
        "intent": intent,
        "target_seconds": args.target_seconds,
        "max_repair_rounds": args.max_repair_rounds,
        "created": now(),
        "phases": {},
        "failures": [],
        "questions": [],
        "repair_rounds": 0,
    }
    run.save(state)
    print(f"run {run_rel} created for {topic!r}")
    print(f"next: Phase 1 analyze_topic. Write research/brief.json, then `ys.py gate analyze_topic`.")
    return 0


def next_phase(state: dict) -> str | None:
    for phase in PHASE_ORDER:
        if phase not in state["phases"]:
            return phase
    return None


def cmd_status(run: Run, _args: argparse.Namespace) -> int:
    state = run.load()
    print(f"topic: {state['topic']}")
    print(f"run:   {state['run_dir']}")
    print(f"target: {state['target_seconds']}s    repair rounds: "
          f"{state['repair_rounds']}/{state['max_repair_rounds']}")
    for phase in PHASE_ORDER:
        record = state["phases"].get(phase)
        mark = f"PASS {record['at']}" if record else "open"
        print(f"  {phase:<20} {mark}")
    failures = state.get("failures", [])
    if failures:
        print(f"last failure: {failures[-1]['phase']} — {failures[-1]['reason']}")
    nxt = next_phase(state)
    if nxt is None:
        print("all phases passed.")
        return 0
    problems = run_gate(run, state, nxt)
    if problems:
        print(f"next: {nxt} -> `ys.py gate {nxt}` ({len(problems)} problem(s) to resolve)")
        for problem in problems[:5]:
            print(f"  - {problem}")
    else:
        print(f"next: {nxt} is ready -> `ys.py gate {nxt}`")
    return 0


def cmd_gate(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    phase = args.phase.strip().lower()
    if phase not in PHASE_ORDER:
        raise Refused(f"unknown phase {args.phase!r}")
    position = PHASE_ORDER.index(phase)
    for earlier in PHASE_ORDER[:position]:
        if earlier not in state["phases"]:
            raise Refused(f"phase {earlier!r} has not passed; phases run in plan order")
    if phase == "repair":
        if state["repair_rounds"] >= state["max_repair_rounds"]:
            raise Refused(
                f"repair budget exhausted ({state['repair_rounds']}/{state['max_repair_rounds']})"
            )
    problems = run_gate(run, state, phase)
    if problems:
        print(f"PHASE {phase} FAILED ({len(problems)} problem{'s' * (len(problems) != 1)}):",
              file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    state["phases"][phase] = {"at": now()}
    if phase == "repair":
        state["repair_rounds"] += 1
    run.save(state)
    print(f"PHASE {phase} PASSED")
    nxt = next_phase(state)
    if nxt is not None:
        print(f"next: {nxt}")
    else:
        print("all phases passed; the deliverable is complete.")
    return 0


def cmd_review(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    run_dir = run.run_dir(state)
    if not run_dir.is_dir():
        raise Refused(f"the run directory {run_dir} does not exist")
    scene_design, accuracy = _import_reviews()
    design = scene_design.review_run(run_dir)
    accurate = accuracy.review_run(run_dir)
    if args.json:
        print(json.dumps({"scene_quality": design, "scene_accuracy": accurate},
                         indent=2, sort_keys=True))
    else:
        for title, report in (("quality", design), ("accuracy", accurate)):
            verdict = "PASS" if report.get("ok") else "FAIL"
            print(f"{title}: {verdict}")
            for point in report.get("points", []):
                mark = "ok  " if point.get("ok") else "FAIL"
                print(f"  {mark} {point.get('name')}: {point.get('detail', '')}")
    return 0 if (design.get("ok") and accurate.get("ok")) else 1


def cmd_check(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    run_dir = run.run_dir(state)
    # A FILE is checked against the phase contract that owns it.
    mapping = {
        "research/brief.json": ("analyze_topic", check_topic_brief),
        "research/references.json": ("research", check_references),
        "research/claim-verification.json": ("verify_research", check_claim_verification),
        "script/script.md": ("write_script", lambda d: check_script(d, state["target_seconds"])),
        "script/script-review.json": ("verify_script", check_script_review),
        "storyboard/storyboard.json": ("storyboard", lambda d: check_storyboard(d, state["target_seconds"])),
        "stock/asset-manifest.json": ("source_assets", check_asset_manifest),
        "reports/engine-report.json": ("build_engine", check_engine_report),
        "reports/scene-validation.json": ("validate_scenes", check_scene_validation),
        "reports/quality-control.json": ("validate_video", check_quality_control),
        "rendering/render-manifest.json": ("render_compose", check_render_manifest),
        "deliverable.json": ("deliver", check_deliverable),
    }
    relative = args.file.strip().lstrip("./")
    if relative not in mapping:
        raise Refused(
            f"no contract for {relative!r}; known files: {', '.join(sorted(mapping))}"
        )
    _phase, check = mapping[relative]
    try:
        path = resolve_in_run_dir(run_dir, relative)
    except ValueError as exc:
        raise Refused(str(exc)) from exc
    if not path.is_file():
        print(f"{relative} is missing", file=sys.stderr)
        return 1
    problems = check(run_dir)
    if problems:
        print(f"{relative} FAILED ({len(problems)} problem(s)):", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    print(f"{relative} PASSED")
    return 0


def cmd_select(run: Run, args: argparse.Namespace) -> int:
    """Rank the catalogue for one scene and record the shortlist in the storyboard."""
    state = run.load()
    run_dir = run.run_dir(state)
    selector, catalogue = _import_selection()
    try:
        brief = selector.SceneBrief(
            scene_id=args.scene_id,
            intent=args.intent or "",
            required_categories=tuple(args.category or ()),
            technologies=tuple(args.technology or ()),
            require_react=bool(args.require_react),
            needs_automation=bool(args.needs_automation),
            limit=max(1, min(int(args.limit), 10)),
        )
    except (TypeError, ValueError) as exc:
        raise Refused(str(exc)) from exc
    result = selector.select_resources(catalogue.load_catalogue(), brief).to_dict()
    target = run_dir / "storyboard" / "resource-selection.json"
    payload: dict = {}
    if target.is_file():
        try:
            existing = json.loads(target.read_text(encoding="utf-8"))
            if isinstance(existing, dict):
                payload = existing
        except (OSError, ValueError):
            payload = {}
    scenes = payload.get("scenes")
    if not isinstance(scenes, dict):
        scenes = {}
    scenes[args.scene_id] = result
    payload["scenes"] = scenes
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n")
    print(f"{args.scene_id}: {len(result['ranked'])} candidate(s) from "
          f"{result['considered']} entries; needs_research={result['needs_research']}")
    for candidate in result["ranked"]:
        print(f"  {candidate['id']:<24} score={candidate['score']:<4} {candidate['category']}")
    if result["needs_research"]:
        print(f"  nothing fits: {result['reason']}")
        print("  this is a recorded decision to research a new resource, not a hint to browse.")
    return 0


def cmd_paths(run: Run, _args: argparse.Namespace) -> int:
    state = run.load()
    run_dir = run.run_dir(state)
    print(str(run_dir))
    return 0


def cmd_verify_frames(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    directory = Path(args.frames) if args.frames else run.run_dir(state) / "rendering/frames"
    if not directory.is_dir():
        print(f"no frames directory at {directory}", file=sys.stderr)
        return 1
    frames = sorted(directory.glob("*.png"))
    if not frames:
        print(f"{directory} holds no PNG frames", file=sys.stderr)
        return 1
    problems = []
    zero = [frame.name for frame in frames if frame.stat().st_size <= 0]
    if zero:
        problems.append(f"{len(zero)} zero-byte frame(s): {', '.join(zero[:3])}")
    expected = args.expected
    if expected is not None and len(frames) != expected:
        problems.append(f"{len(frames)} frames present, {expected} expected")
    # A PNG must start with its 8-byte signature; a truncated capture does not.
    for frame in frames:
        with frame.open("rb") as handle:
            if handle.read(8) != b"\x89PNG\r\n\x1a\n":
                problems.append(f"{frame.name} is not a PNG")
                break
    if problems:
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    print(f"{len(frames)} frame(s) verified in {directory}")
    return 0


def cmd_verify_video(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    path = Path(args.video) if args.video else run.run_dir(state) / "composition/final.mp4"
    if not path.is_file():
        print(f"no video at {path}", file=sys.stderr)
        return 1
    problems, facts = verify_video(path, state["target_seconds"])
    report = {"file": str(path), "facts": facts, "problems": problems, "ok": not problems}
    run_dir = run.run_dir(state)
    (run_dir / "reports" / "video-validation.json").write_text(
        json.dumps(report, indent=2) + "\n"
    )
    if problems:
        print("VIDEO INVALID:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    print(f"video valid: {facts.get('duration', 0):.1f}s, {facts.get('streams', 0)} stream(s)")
    return 0


def cmd_deliver(run: Run, _args: argparse.Namespace) -> int:
    state = run.load()
    run_dir = run.run_dir(state)
    problems = check_deliverable(run_dir)
    if problems:
        print("DELIVERY INCOMPLETE:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    print("delivery complete: every required artifact exists and is non-empty")
    return 0


def cmd_ask(run: Run, args: argparse.Namespace) -> int:
    """Record a question and its answer, so an assumption is never silent."""
    state = run.load()
    if len(args.question.strip()) < 10:
        raise Refused("record the actual question (at least 10 characters)")
    entry = {"question": args.question.strip(), "answer": args.answer.strip(),
             "assumption": bool(args.assumption), "at": now()}
    state["questions"].append(entry)
    run.save(state)
    if entry["assumption"]:
        print("recorded as an assumption: say so in the phase artifact that relies on it")
    else:
        print("question recorded with its answer")
    return 0


def cmd_fail(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    phase = args.phase.strip().lower()
    if phase not in PHASE_ORDER:
        raise Refused(f"unknown phase {args.phase!r}")
    if len(args.reason.strip()) < 10:
        raise Refused("a failure needs a concrete reason")
    run_dir = run.run_dir(state)
    gaps = artifact_gaps(run_dir, PHASE_ARTIFACTS.get(phase, ())) if run_dir.is_dir() else []
    receipt = {
        "phase": phase,
        "reason": args.reason.strip(),
        "attempts": MAX_ATTEMPTS,
        "missing": gaps,
        "at": now(),
        "note": "attempt exhaustion is recorded, never rendered as progress",
    }
    (run_dir / "reports").mkdir(parents=True, exist_ok=True)
    (run_dir / "reports" / f"phase-failed-{phase}.json").write_text(
        json.dumps(receipt, indent=2) + "\n"
    )
    state["failures"].append({"phase": phase, "reason": receipt["reason"], "at": receipt["at"]})
    run.save(state)
    print(f"FAILED receipt written: reports/phase-failed-{phase}.json")
    for gap in gaps:
        print(f"  - still missing: {gap}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--root", default=".", help="workspace root (default: cwd)")
    ap.add_argument("--artifacts", default=DEFAULT_ARTIFACTS,
                    help=f"state directory relative to root (default: {DEFAULT_ARTIFACTS})")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("init")
    p.add_argument("request", nargs="+", help="the requested topic, in your own words")
    p.add_argument("--topic", default="")
    p.add_argument("--output-root", default=DEFAULT_OUTPUT_ROOT)
    p.add_argument("--target-seconds", type=float, default=TARGET_SECONDS)
    p.add_argument("--max-repair-rounds", type=int, default=4)
    p.add_argument("--force", action="store_true")
    sub.add_parser("status")
    sub.add_parser("paths")
    p = sub.add_parser("review")
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("gate")
    p.add_argument("phase")
    p = sub.add_parser("select")
    p.add_argument("scene_id")
    p.add_argument("--intent", default="")
    p.add_argument("--category", action="append", default=[])
    p.add_argument("--technology", action="append", default=[])
    p.add_argument("--require-react", action="store_true")
    p.add_argument("--needs-automation", action="store_true")
    p.add_argument("--limit", type=int, default=3)
    p = sub.add_parser("check")
    p.add_argument("file")
    p = sub.add_parser("verify-frames")
    p.add_argument("frames", nargs="?", default="")
    p.add_argument("--expected", type=int, default=None)
    p = sub.add_parser("verify-video")
    p.add_argument("video", nargs="?", default="")
    sub.add_parser("deliver")
    p = sub.add_parser("ask")
    p.add_argument("question")
    p.add_argument("answer")
    p.add_argument("--assumption", action="store_true")
    p = sub.add_parser("fail")
    p.add_argument("phase")
    p.add_argument("--reason", default="")
    return ap


COMMANDS = {
    "init": cmd_init, "status": cmd_status, "paths": cmd_paths, "review": cmd_review,
    "gate": cmd_gate, "select": cmd_select, "check": cmd_check, "verify-frames": cmd_verify_frames,
    "verify-video": cmd_verify_video, "deliver": cmd_deliver, "ask": cmd_ask,
    "fail": cmd_fail,
}


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    run = Run(Path(args.root), args.artifacts)
    try:
        return COMMANDS[args.cmd](run, args)
    except Refused as exc:
        print(f"refused: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
