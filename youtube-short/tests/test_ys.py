"""Proof that the phase gates, the artifact guard and both scene reviews can fail."""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import pytest

SKILL = Path(__file__).resolve().parent.parent
YS = SKILL / "scripts" / "ys.py"
spec = importlib.util.spec_from_file_location("ys", YS)
ys = importlib.util.module_from_spec(spec)
sys.modules["ys"] = ys
spec.loader.exec_module(ys)

LONG = "Observed on the reference and recorded with its source, reproduced twice. " * 4

GOOD_SPEC = {
    "scene_id": "scene-001",
    "spec_version": 1,
    "pedagogical_claim": {
        "claim": "Entangled particles share one joint quantum state, not a hidden pre-set value.",
        "viewer_takeaway": "Entanglement is a correlation that is not signalling.",
        "misconception_fixed": "It does not let information travel faster than light.",
    },
    "technology": {
        "surface": "declarative",
        "catalogue_id": "design-system",
        "justification": "A calm declarative timeline shows the correlation without competing motion.",
    },
    "composition": {
        "focal_point": "the two linked particles at centre stage",
        "layers": ["background", "diagram", "text"],
        "max_elements": 4,
        "safe_area": True,
    },
    "typography": {
        "headline_px": 96,
        "body_px": 48,
        "font_family": "Inter",
        "max_words_per_line": 8,
    },
    "motion_storyline": {
        "beats": [
            {"at": 0, "what": "particles appear separately"},
            {"at": 3, "what": "the shared link draws between them"},
            {"at": 6, "what": "the link pulses once and settles"},
        ]
    },
    "palette": {
        "provenance": "design system tokens from design-system.css",
        "background": "#05070f",
        "foreground": "#f4f7ff",
        "accent": "#4ea8ff",
    },
    "accessibility": {
        "contrast_pairs": [{"foreground": "#f4f7ff", "background": "#05070f", "use": "body"}],
        "alt_text": "Two particles joined by a glowing link",
        "reduced_motion_note": "The timeline holds a static frame when reduced motion is requested.",
    },
    "scientific_accuracy": {
        "quantitative": False,
        "data_source": "",
        "scale": "",
        "note": "The scene states no measurement; it illustrates correlation only.",
    },
}

GOOD_SCENE_HTML = """<!doctype html>
<html><head><link rel="stylesheet" href="../shared/css/design-system.css"></head>
<body><main id="scene" data-scene-id="scene-001" data-scene-duration="6">
<section data-layer="background"></section><section data-layer="diagram"></section>
<section data-layer="text"><h1 style="font-size:96px">Entanglement</h1>
<p style="font-size:48px">Two particles share one state.</p></section>
</main>
<script src="../shared/js/runtime.js"></script>
<script>
defineScene('scene-001', (scene) => {
  scene.timeline([{at: 0, set: {opacity: 0}}, {at: 3, set: {opacity: 1}}]);
  return { duration: 6 };
});
</script></body></html>
"""

GOOD_STYLES = "h1 { font-size: 96px } p { font-size: 48px } #scene { width: 1080px; height: 1920px }"


def run(root: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(YS), "--root", str(root), *args],
                          capture_output=True, text=True)


@pytest.fixture
def workspace(tmp_path: Path) -> Path:
    (tmp_path / "project").mkdir()
    return tmp_path


def init_run(workspace: Path) -> Path:
    result = run(workspace, "init", "How Quantum Entanglement Works")
    assert result.returncode == 0, result.stderr
    state = json.loads((workspace / ys.DEFAULT_ARTIFACTS / "state.json").read_text())
    return (workspace / state["run_dir"]).resolve()


def write_json(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2))


def complete_scene(run_dir: Path, spec: dict | None = None) -> None:
    scene = run_dir / "animations" / "scene-001"
    scene.mkdir(parents=True, exist_ok=True)
    (scene / "index.html").write_text(GOOD_SCENE_HTML)
    (scene / "styles.css").write_text(GOOD_STYLES)
    import hashlib

    files = {
        name: hashlib.sha256((scene / name).read_bytes()).hexdigest()
        for name in ("index.html", "styles.css")
    }
    write_json(run_dir / "rendering" / "scene-manifest.json", {"scenes": [
        {"id": "scene-001", "duration": 6, "technology": "declarative", "files": files}]})
    write_json(run_dir / "rendering" / "scene-design.json",
               {"scenes": [spec if spec is not None else GOOD_SPEC]})
    write_json(run_dir / "rendering" / "scene-accuracy.json",
               {"scene-001": {"scene_id": "scene-001", "quantitative": False,
                              "note": "The scene shows no number, axis or measurement at all."}})


def pass_to(run_dir: Path, workspace: Path, upto: str) -> None:
    """Fill every phase's artifacts up to and including *upto* and pass its gates."""
    write_json(run_dir / "research" / "brief.json", {
        "topic": "How Quantum Entanglement Works", "audience": "curious adults",
        "learning_objectives": ["state what entanglement is"]})
    (run_dir / "research" / "research.md").write_text("# Research\n\n" + LONG)
    write_json(run_dir / "research" / "references.json", {"references": [
        {"title": "Quantum entanglement", "url": "https://plato.stanford.edu/entries/qt-entangle/"}]})
    write_json(run_dir / "research" / "claim-verification.json", {"claims": [
        {"claim": "Entangled pairs share a joint state", "verdict": "supported",
         "evidence": "Stanford Encyclopedia of Philosophy, section 2"}]})
    sentence = ("A quantum system can be described by one shared state across two distant "
                "particles and that correlation is real even though neither carries a message. ")
    (run_dir / "script" / "script.md").write_text("# Script\n\n" + sentence * 7)
    write_json(run_dir / "script" / "script-review.json", {"verdict": "approved", "findings": [
        {"finding": "Every factual statement traces to the dossier", "severity": "info"}]})
    write_json(run_dir / "storyboard" / "storyboard.json", {"scenes": [
        {"id": "scene-001", "title": "Two particles", "duration": 30,
         "narration": "part one", "visual": "two linked dots"},
        {"id": "scene-002", "title": "The link", "duration": 46,
         "narration": "part two", "visual": "a drawn correlation"}]})
    (run_dir / "storyboard" / "storyboard.md").write_text("# Storyboard\n\nTwo scenes.\n")
    write_json(run_dir / "storyboard" / "resource-selection.json", {"scenes": {
        "scene-001": {"scene_id": "scene-001", "ranked": [{"id": "design-system"}],
                      "needs_research": False},
        "scene-002": {"scene_id": "scene-002", "ranked": [{"id": "design-system"}],
                      "needs_research": False}}})
    (run_dir / "stock" / "videos" / "clip.mp4").write_bytes(b"video-bytes")
    write_json(run_dir / "stock" / "asset-manifest.json", {"assets": [
        {"platform": "mixkit", "source_url": "https://mixkit.co/x",
         "local_path": "stock/videos/clip.mp4"}]})
    write_json(run_dir / "reports" / "engine-report.json", {"checks": [
        {"name": "ffmpeg", "ok": True}, {"name": "probe", "ok": True}]})
    complete_scene(run_dir)
    write_json(run_dir / "reports" / "scene-validation.json", {"ok": True, "findings": []})
    with wave.open(str(run_dir / "narration" / "narration.wav"), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(22050)
        handle.writeframes(b"\x00\x00" * int(22050 * 70))
    (run_dir / "narration" / "transcript.txt").write_text("Two particles share one state.")
    (run_dir / "subtitles" / "subtitles.srt").write_text(
        "1\n00:00:00,000 --> 00:00:69,000\nTwo particles share one state.\n")
    (run_dir / "subtitles" / "subtitles.ass").write_text("[Script Info]\n")
    write_json(run_dir / "rendering" / "render-manifest.json", {
        "engine": {"name": "cloakbrowser", "version": "1.0"},
        "scenes": [{"id": "scene-001", "frames": 180, "expected_frames": 180}]})
    (run_dir / "composition" / "final.mp4").write_bytes(b"x" * 2048)
    write_json(run_dir / "reports" / "video-validation.json", {"ok": True})
    write_json(run_dir / "reports" / "quality-control.json", {"ok": True, "checks": [
        {"name": "duration", "ok": True}]})
    write_json(run_dir / "reports" / "repair-1.json", {"round": 1, "route": "repair_rerender"})
    write_json(run_dir / "deliverable.json", {"video": "composition/final.mp4",
                                              "summary": "A 76-second vertical short.",
                                              "limitations": []})
    (run_dir / "logs" / "run-summary.md").write_text("# Run summary\n\nDelivered.\n")
    order = ys.PHASE_ORDER[: ys.PHASE_ORDER.index(upto) + 1]
    for phase in order:
        result = run(workspace, "gate", phase)
        assert result.returncode == 0, f"{phase}: {result.stderr}"


def test_init_creates_the_run_structure(workspace: Path) -> None:
    run_dir = init_run(workspace)
    for sub in ("research", "script", "storyboard", "animations/shared/js",
                "rendering/frames", "composition", "reports", "logs"):
        assert (run_dir / sub).is_dir(), sub
    assert (run_dir / "metadata.json").is_file()


def test_gate_refuses_a_phase_with_no_artifacts(workspace: Path) -> None:
    init_run(workspace)
    result = run(workspace, "gate", "analyze_topic")
    assert result.returncode == 1 and "research/brief.json (missing)" in result.stderr


def test_phases_run_in_plan_order(workspace: Path) -> None:
    init_run(workspace)
    result = run(workspace, "gate", "research")
    assert result.returncode == 2 and "has not passed" in result.stderr


def test_an_empty_artifact_is_not_evidence(workspace: Path) -> None:
    run_dir = init_run(workspace)
    write_json(run_dir / "research" / "brief.json", {
        "topic": "x", "audience": "y", "learning_objectives": ["z"]})
    (run_dir / "metadata.json").write_text("")
    assert run(workspace, "gate", "analyze_topic").returncode == 1


def test_corrupt_json_is_rejected(workspace: Path) -> None:
    run_dir = init_run(workspace)
    write_json(run_dir / "research" / "brief.json", {
        "topic": "x", "audience": "y", "learning_objectives": ["z"]})
    (run_dir / "research" / "research.md").write_text(LONG)
    (run_dir / "research" / "references.json").write_text("{not json")
    assert run(workspace, "gate", "analyze_topic").returncode == 0
    result = run(workspace, "gate", "research")
    assert result.returncode == 1 and "not valid JSON" in result.stderr


def test_path_traversal_is_refused(workspace: Path) -> None:
    run_dir = init_run(workspace)
    (workspace / "secret.json").write_text('{"x": 1}')
    try:
        ys.resolve_in_run_dir(run_dir, "../secret.json")
    except ValueError as exc:
        assert "escapes" in str(exc)
    else:  # pragma: no cover
        raise AssertionError("traversal was not refused")


def test_the_scene_reviews_fail_a_bad_scene(workspace: Path) -> None:
    run_dir = init_run(workspace)
    broken = json.loads(json.dumps(GOOD_SPEC))
    broken["pedagogical_claim"]["claim"] = "TODO"
    broken["typography"]["headline_px"] = 12
    broken["composition"]["layers"] = ["sky"]
    complete_scene(run_dir, broken)
    result = run(workspace, "review", "--json")
    assert result.returncode == 1
    report = json.loads(result.stdout)
    failing = [p["name"] for p in report["scene_quality"]["points"] if not p["ok"]]
    assert "pedagogical_claim_is_teachable" in failing
    assert "typography_is_readable" in failing
    assert "composition_fits_the_stage" in failing


def test_the_scene_reviews_pass_a_correct_scene(workspace: Path) -> None:
    run_dir = init_run(workspace)
    complete_scene(run_dir)
    result = run(workspace, "review")
    assert result.returncode == 0, result.stdout + result.stderr


def test_a_cropped_axis_fails_the_accuracy_review(workspace: Path) -> None:
    run_dir = init_run(workspace)
    spec = json.loads(json.dumps(GOOD_SPEC))
    spec["scientific_accuracy"] = {
        "quantitative": True,
        "data_source": "https://ourworldindata.org/x",
        "scale": "linear",
        "note": "A chart of the measured value over time.",
    }
    complete_scene(run_dir, spec)
    write_json(run_dir / "rendering" / "scene-accuracy.json", {"scene-001": {
        "scene_id": "scene-001",
        "quantitative": True,
        "note": "Bars of the measured value by year.",
        "data_source": {"name": "Our World in Data", "url": "https://ourworldindata.org/x",
                        "retrieved": "2026-01-01", "caption": "Source: Our World in Data"},
        "scale": {"kind": "linear", "axes": [
            {"axis": "y", "type": "numeric", "label": "Value", "unit": "%",
             "min": 40, "max": 100, "zero_baseline": True, "break": False}]},
        "statistics": [{"text": "66%", "value": 66, "unit": "%",
                        "source": "Our World in Data"}],
    }})
    result = run(workspace, "review", "--json")
    assert result.returncode == 1
    report = json.loads(result.stdout)
    failing = [p["name"] for p in report["scene_accuracy"]["points"] if not p["ok"]]
    assert "scale_is_not_misleading" in failing


def test_the_script_word_budget_is_enforced(workspace: Path) -> None:
    run_dir = init_run(workspace)
    pass_to(run_dir, workspace, "verify_research")
    (run_dir / "script" / "script.md").write_text("# Script\n\nToo short to be a 75-second short.\n")
    result = run(workspace, "gate", "write_script")
    assert result.returncode == 1 and "at least 120" in result.stderr


def test_the_storyboard_must_fill_the_minimum_duration(workspace: Path) -> None:
    run_dir = init_run(workspace)
    pass_to(run_dir, workspace, "verify_script")
    write_json(run_dir / "storyboard" / "storyboard.json", {"scenes": [
        {"id": "scene-001", "title": "x", "duration": 10, "narration": "y", "visual": "z"}]})
    (run_dir / "storyboard" / "storyboard.md").write_text("# Storyboard\n")
    write_json(run_dir / "storyboard" / "resource-selection.json", {"scenes": {
        "scene-001": {"scene_id": "scene-001", "ranked": [{"id": "design-system"}],
                      "needs_research": False}}})
    result = run(workspace, "gate", "storyboard")
    assert result.returncode == 1 and "floor is 60s" in result.stderr


def test_narration_and_cues_must_agree(workspace: Path) -> None:
    run_dir = init_run(workspace)
    pass_to(run_dir, workspace, "validate_scenes")
    with wave.open(str(run_dir / "narration" / "narration.wav"), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(22050)
        handle.writeframes(b"\x00\x00" * int(22050 * 5))  # five seconds
    (run_dir / "narration" / "transcript.txt").write_text("short")
    (run_dir / "subtitles" / "subtitles.srt").write_text(
        "1\n00:00:00,000 --> 00:00:69,000\nA cue past the audio.\n")
    (run_dir / "subtitles" / "subtitles.ass").write_text("[Script Info]\n")
    result = run(workspace, "gate", "narration")
    assert result.returncode == 1
    assert "floor is 60s" in result.stderr and "ends at" in result.stderr


def test_a_false_delivery_is_refused(workspace: Path) -> None:
    run_dir = init_run(workspace)
    pass_to(run_dir, workspace, "validate_video")
    write_json(run_dir / "deliverable.json", {"video": "composition/final.mp4",
                                              "summary": "Claimed.", "limitations": []})
    (run_dir / "logs" / "run-summary.md").write_text("# Run\n")
    (run_dir / "composition" / "final.mp4").unlink()
    result = run(workspace, "deliver")
    assert result.returncode == 1 and "final.mp4" in result.stderr


def test_repair_rounds_and_failure_receipts(workspace: Path) -> None:
    run_dir = init_run(workspace)
    pass_to(run_dir, workspace, "validate_video")
    # Start with no repair receipt: the gate refuses, and the failure receipt records the gap.
    (run_dir / "reports" / "repair-1.json").unlink()
    assert run(workspace, "gate", "repair").returncode == 1
    assert run(workspace, "fail", "repair", "--reason", "The video could not be composed").returncode == 0
    receipt = json.loads((run_dir / "reports" / "phase-failed-repair.json").read_text())
    assert receipt["phase"] == "repair" and receipt["missing"]
    write_json(run_dir / "reports" / "repair-1.json", {"round": 1})
    assert run(workspace, "gate", "repair").returncode == 0
    state = json.loads((workspace / ys.DEFAULT_ARTIFACTS / "state.json").read_text())
    assert state["repair_rounds"] == 1


def test_questions_and_assumptions_are_recorded(workspace: Path) -> None:
    init_run(workspace)
    assert run(workspace, "ask", "Which audience is this for?", "Curious adults.",
               "--assumption").returncode == 0
    state = json.loads((workspace / ys.DEFAULT_ARTIFACTS / "state.json").read_text())
    assert state["questions"][0]["assumption"] is True


def test_a_full_run_reaches_every_phase(workspace: Path) -> None:
    run_dir = init_run(workspace)
    pass_to(run_dir, workspace, "deliver")
    result = run(workspace, "status")
    assert "all phases passed" in result.stdout


def test_frames_are_checked_for_signature_and_count(workspace: Path) -> None:
    run_dir = init_run(workspace)
    frames = run_dir / "rendering" / "frames"
    (frames / "frame-000.png").write_bytes(b"not a png")
    assert run(workspace, "verify-frames").returncode == 1
    (frames / "frame-000.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"0" * 16)
    assert run(workspace, "verify-frames", "--expected", "1").returncode == 0
    assert run(workspace, "verify-frames", "--expected", "5").returncode == 1


@pytest.mark.skipif(shutil.which("ffprobe") is None, reason="ffprobe is not installed")
def test_video_validation_rejects_a_non_video(workspace: Path) -> None:
    run_dir = init_run(workspace)
    (run_dir / "composition" / "final.mp4").write_bytes(b"not an mp4")
    assert run(workspace, "verify-video").returncode == 1
    report = json.loads((run_dir / "reports" / "video-validation.json").read_text())
    assert report["ok"] is False


def test_init_refuses_to_overwrite_a_run(workspace: Path) -> None:
    init_run(workspace)
    assert run(workspace, "init", "Another topic").returncode == 2


def test_select_records_a_deterministic_shortlist(workspace: Path) -> None:
    run_dir = init_run(workspace)
    first = run(workspace, "select", "scene-003", "--intent", "explain-field",
                "--category", "webgl-shader", "--limit", "2")
    assert first.returncode == 0, first.stderr
    recorded = json.loads((run_dir / "storyboard" / "resource-selection.json").read_text())
    ranked = [item["id"] for item in recorded["scenes"]["scene-003"]["ranked"]]
    assert ranked, "the catalogue has a webgl-shader entry"
    # A second run against the same brief gives the same ranking.
    assert run(workspace, "select", "scene-003", "--intent", "explain-field",
               "--category", "webgl-shader", "--limit", "2").returncode == 0
    again = json.loads((run_dir / "storyboard" / "resource-selection.json").read_text())
    assert [item["id"] for item in again["scenes"]["scene-003"]["ranked"]] == ranked


def test_select_refuses_an_unknown_intent(workspace: Path) -> None:
    init_run(workspace)
    result = run(workspace, "select", "scene-001", "--intent", "explain-everything")
    assert result.returncode == 2


def test_the_storyboard_gate_requires_a_shortlist(workspace: Path) -> None:
    run_dir = init_run(workspace)
    pass_to(run_dir, workspace, "verify_script")
    write_json(run_dir / "storyboard" / "storyboard.json", {"scenes": [
        {"id": "scene-001", "title": "x", "duration": 61, "narration": "y", "visual": "z"}]})
    (run_dir / "storyboard" / "storyboard.md").write_text("# Storyboard\n")
    (run_dir / "storyboard" / "resource-selection.json").unlink()
    result = run(workspace, "gate", "storyboard")
    assert result.returncode == 1 and "resource-selection.json is missing" in result.stderr
