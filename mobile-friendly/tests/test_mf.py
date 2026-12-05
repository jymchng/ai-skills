"""Proof that the phase gates and the change guard can fail."""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

SKILL = Path(__file__).resolve().parent.parent
MF = SKILL / "scripts" / "mf.py"
spec = importlib.util.spec_from_file_location("mf", MF)
mf = importlib.util.module_from_spec(spec)
sys.modules["mf"] = mf
spec.loader.exec_module(mf)

LONG = "Observed on the running application with a touch profile, reproduced twice. " * 4


def run(root: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(MF), "--root", str(root), *args],
                          capture_output=True, text=True)


@pytest.fixture
def app(tmp_path: Path) -> Path:
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "app.css").write_text("body { margin: 0 }\n")
    return tmp_path


def art(app: Path) -> Path:
    return app / "artifacts" / "mobile-friendly"


def complete(app: Path, phase: int, extra: dict[str, str] | None = None) -> None:
    """Fill every file of a phase with DONE content (and screenshots)."""
    _, files, shots = mf.LAYOUT[phase]
    base = art(app) / mf.LAYOUT[phase][0]
    for name in files:
        text = (extra or {}).get(name, LONG)
        (base / name).write_text(f"{mf.DONE_MARKER}\n# {name}\n\n{text}\n")
    for sub in shots:
        (base / sub).mkdir(parents=True, exist_ok=True)
        (base / sub / "shot.png").write_bytes(b"png")


FINDING = """## MF-001 — Navigation is inaccessible

- Route: /dashboard
- Component: PrimarySidebar
- Viewport: 375x812
- Category: Navigation
- Severity: P0
- Reproducibility: Always
- Confidence: High

### Current Behaviour

The sidebar is hidden below 768px with no replacement.

### Expected Behaviour

All sections reachable through a mobile navigation mechanism.

### Evidence

- Screenshot: screenshots/dashboard-375.png

### User Impact

Users cannot reach most features.
"""


def pass_gates(app: Path, upto: int) -> None:
    vp = " ".join(mf.VIEWPORTS_INTERROGATION)
    docs = {
        0: {},
        1: {"mobile-interrogation.md": LONG + vp},
        2: {"findings.md": FINDING, "evidence-index.md": LONG + " MF-001"},
        3: {"gap-register.md": "| ID | Findings | Class | Gap |\n| - | - | - | - |\n"
            "| GAP-001 | MF-001 | Critical | No mobile navigation at all |\n" + LONG},
        4: {"enhancement-register.md": "| ID | Findings | Problem |\n| - | - | - |\n"
            "| ENH-001 | MF-001 | Add a drawer |\n" + LONG},
        5: {"reference-sources.md": LONG + " https://www.w3.org/TR/WCAG22/"},
        6: {},
        7: {"acceptance-criteria.md": LONG + " ENH-001",
            "implementation-task-register.md": "| ID | Enhancements | Task | Status | Notes |\n"
            "| - | - | - | - | - |\n| T-001 | ENH-001 | Drawer | Open | |\n" + LONG},
    }
    for n in range(0, upto + 1):
        complete(app, n, docs[n])
        r = run(app, "gate", str(n))
        assert r.returncode == 0, r.stderr


def test_init_creates_stubs_that_fail_gate_zero(app: Path) -> None:
    assert run(app, "init").returncode == 0
    r = run(app, "gate", "0")
    assert r.returncode == 1
    assert "status marker" in r.stderr


def test_gates_are_strictly_ordered(app: Path) -> None:
    run(app, "init")
    r = run(app, "gate", "3")
    assert r.returncode == 2 and "gate 0 has not passed" in r.stderr


def test_happy_path_unlocks_implementation(app: Path) -> None:
    run(app, "init")
    pass_gates(app, 7)
    r = run(app, "begin-implementation")
    assert r.returncode == 0, r.stderr
    assert "UNLOCKED" in r.stdout
    task = art(app) / "07-implementation-plan" / "implementation-task-register.md"
    r = run(app, "gate", "8")
    assert r.returncode == 1 and "must be Done or Deferred" in r.stderr
    task.write_text(task.read_text().replace("| Open |", "| Done |"))
    complete(app, 8)
    assert run(app, "gate", "8").returncode == 0


def test_begin_implementation_refused_before_gates(app: Path) -> None:
    run(app, "init")
    assert run(app, "begin-implementation").returncode == 2


def test_application_edit_before_implementation_blocks_gate(app: Path) -> None:
    run(app, "init")
    (app / "src" / "app.css").write_text("body { margin: 8px }\n")
    complete(app, 0)
    r = run(app, "gate", "0")
    assert r.returncode == 1 and "[guard] modified: src/app.css" in r.stderr
    assert run(app, "guard").returncode == 1
    run(app, "allow", "src/app.css", "baseline test run rewrites this file")
    assert run(app, "gate", "0").returncode == 0


def test_audit_only_locks_everything(app: Path) -> None:
    run(app, "init", "--audit-only")
    assert not (art(app) / "08-implementation").exists()
    pass_gates(app, 7)
    assert run(app, "begin-implementation").returncode == 2
    assert run(app, "gate", "8").returncode == 2
    (app / "src" / "new.tsx").write_text("export {}\n")
    assert run(app, "guard").returncode == 1
    out = run(app, "status").stdout
    assert "NOT been made mobile-friendly" in out


def test_finding_without_evidence_fails_gate_two(app: Path) -> None:
    run(app, "init")
    pass_gates(app, 1)
    complete(app, 2, {"findings.md": FINDING.replace("- Screenshot: screenshots/dashboard-375.png",
                                                     "Looked bad."),
                      "evidence-index.md": LONG + " MF-001"})
    r = run(app, "gate", "2")
    assert r.returncode == 1 and "Screenshot:" in r.stderr


def test_gap_must_cite_a_real_finding(app: Path) -> None:
    run(app, "init")
    pass_gates(app, 2)
    complete(app, 3, {"gap-register.md": "| ID | Findings | Class |\n| - | - | - |\n"
                      "| GAP-001 | MF-999 | High |\n" + LONG})
    r = run(app, "gate", "3")
    assert r.returncode == 1
    assert "unknown finding" in r.stderr and "MF-001" in r.stderr


def test_p0_without_enhancement_or_deferral_fails_gate_four(app: Path) -> None:
    run(app, "init")
    pass_gates(app, 3)
    complete(app, 4, {"enhancement-register.md": LONG})
    assert run(app, "gate", "4").returncode == 1
    complete(app, 4, {"enhancement-register.md": LONG + "\nDeferred: MF-001 — needs backend work"})
    assert run(app, "gate", "4").returncode == 0


def test_missing_screenshots_need_a_documented_limitation(app: Path) -> None:
    run(app, "init")
    complete(app, 0)
    shots = art(app) / "00-reconnaissance" / "baseline-screenshots"
    for f in shots.glob("*.png"):
        f.unlink()
    assert run(app, "gate", "0").returncode == 1
    (shots / "limitations.md").write_text("No browser could be launched in this sandbox environment.")
    assert run(app, "gate", "0").returncode == 0


def test_stub_example_in_findings_template_is_ignored() -> None:
    text = re.sub(r"<!--.*?-->", "", (SKILL / "templates" / "findings.md").read_text(), flags=re.S)
    assert mf.parse_findings(text) == {}


def test_parse_findings_extracts_fields() -> None:
    found = mf.parse_findings(FINDING)
    assert set(found) == {"MF-001"}
    assert mf.severity_of(found["MF-001"]) == "P0"


def test_state_records_mode(app: Path) -> None:
    run(app, "init", "--audit-only", "--scope", "checkout")
    state = json.loads((art(app) / "state.json").read_text())
    assert state["audit_only"] is True and state["scope"] == "checkout"


def test_init_refuses_to_overwrite_a_run(app: Path) -> None:
    run(app, "init")
    assert run(app, "init").returncode == 2
