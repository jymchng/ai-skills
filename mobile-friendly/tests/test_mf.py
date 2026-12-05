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
SURFACES = ("| Key | Surface | Route | How it opens | Opened | Scanned |\n"
            "| - | - | - | - | - | - |\n"
            "| output-console | Output panel, console tab | /builder | dock button, tab | yes | "
            "L1 no child spills the panel; A1 every icon control named |\n")
VERDICT = "VERDICT: PASS 248/248 checks (9 viewports) — scripts/mf-layout-audit.mjs"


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
        1: {"mobile-interrogation.md": LONG + vp, "surface-inventory.md": SURFACES},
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


def pass_gate_one(app: Path, surfaces: str = SURFACES) -> None:
    """Record gate 0, then fill Phase 1 with a given surface inventory."""
    complete(app, 0)
    assert run(app, "gate", "0").returncode == 0
    complete(app, 1, {"mobile-interrogation.md": LONG + " ".join(mf.VIEWPORTS_INTERROGATION),
                      "surface-inventory.md": surfaces})


def measured(app: Path, **over: str) -> None:
    """Complete Phase 9 with verdict-bearing results (any file overridable)."""
    docs = {"test-summary.md": LONG + " ".join(mf.VIEWPORTS_TESTING) + " output-console",
            "layout-results.md": LONG + "\n" + VERDICT + " output-console",
            "interaction-results.md": LONG + "\n" + VERDICT,
            "regression-results.md": LONG + "\n" + VERDICT}
    docs.update(over)
    complete(app, 9, docs)


def pass_eight(app: Path) -> None:
    """Close Phase 8: the task register must be Done before gate 8 passes."""
    task = art(app) / "07-implementation-plan" / "implementation-task-register.md"
    task.write_text(task.read_text().replace("| Open |", "| Done |"))
    complete(app, 8)


def unlocked(app: Path) -> None:
    run(app, "init")
    pass_gates(app, 7)
    assert run(app, "begin-implementation").returncode == 0
    pass_eight(app)
    assert run(app, "gate", "8").returncode == 0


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


def test_gate_nine_requires_a_measured_verdict(app: Path) -> None:
    """A results file made only of prose cannot fail, so it cannot prove anything."""
    unlocked(app)
    complete(app, 9, {"test-summary.md": LONG + " ".join(mf.VIEWPORTS_TESTING) + " output-console"})
    r = run(app, "gate", "9")
    assert r.returncode == 1
    assert "VERDICT" in r.stderr and "layout-results.md" in r.stderr


def test_verdict_needs_a_count_and_a_script(app: Path) -> None:
    unlocked(app)
    measured(app, **{"layout-results.md": LONG + "\nVERDICT: PASS — it looked fine"})
    r = run(app, "gate", "9")
    assert r.returncode == 1 and "check count" in r.stderr
    measured(app, **{"layout-results.md": LONG + "\nVERDICT: PASS 12/12 checks"})
    r = run(app, "gate", "9")
    assert r.returncode == 1 and "must name the script" in r.stderr


def test_gate_nine_rejects_a_failing_verdict(app: Path) -> None:
    unlocked(app)
    measured(app, **{"layout-results.md": LONG + "\nVERDICT: FAIL 240/248 checks — x.mjs"})
    r = run(app, "gate", "9")
    assert r.returncode == 1 and "records a failing harness" in r.stderr


def test_verdict_not_run_belongs_in_limitations(app: Path) -> None:
    unlocked(app)
    measured(app, **{"layout-results.md": LONG + "\nVERDICT: NOT RUN — no browser available"})
    r = run(app, "gate", "9")
    assert r.returncode == 1 and "belongs in limitations.md" in r.stderr


def test_gate_nine_passes_with_verdicts_and_surfaces(app: Path) -> None:
    unlocked(app)
    measured(app)
    r = run(app, "gate", "9")
    assert r.returncode == 0, r.stderr


def test_surface_never_opened_fails_gate_one(app: Path) -> None:
    """Code-split panels are not in the DOM until opened; the inventory is the checklist."""
    run(app, "init")
    pass_gate_one(app, SURFACES.replace("| yes |", "| no |"))
    r = run(app, "gate", "1")
    assert r.returncode == 1 and "Opened is 'no'" in r.stderr


def test_surface_duplicate_key_fails_gate_one(app: Path) -> None:
    run(app, "init")
    header = SURFACES.splitlines()[:2]
    row = SURFACES.splitlines()[2]
    pass_gate_one(app, "\n".join([*header, row, row]) + "\n")
    r = run(app, "gate", "1")
    assert r.returncode == 1 and "appears twice" in r.stderr


def test_empty_surface_inventory_fails_gate_one(app: Path) -> None:
    run(app, "init")
    pass_gate_one(app, "Nothing opened yet.")
    r = run(app, "gate", "1")
    assert r.returncode == 1 and "no `| Key | Surface |" in r.stderr


def test_no_surfaces_is_a_valid_answer(app: Path) -> None:
    """An honest, evidenced 'none' must pass; the same 200-char floor still applies."""
    run(app, "init")
    pass_gate_one(app, "No surfaces: " + LONG + " The router has one static route, and no tab, "
                   "panel, drawer, dialog or popover trigger exists in the rendered DOM.")
    assert run(app, "gate", "1").returncode == 0


def test_unrevisited_surface_fails_gate_ten(app: Path) -> None:
    unlocked(app)
    measured(app)
    assert run(app, "gate", "9").returncode == 0
    complete(app, 10, {"p0-p1-revisit.md": LONG + " MF-001"})
    r = run(app, "gate", "10")
    assert r.returncode == 1 and "output-console" in r.stderr
    complete(app, 10, {"p0-p1-revisit.md": LONG + " MF-001 output-console"})
    assert run(app, "gate", "10").returncode == 0


def test_verdict_command_writes_a_passing_line(app: Path) -> None:
    run(app, "init")
    r = run(app, "verdict", "--results", "layout-results.md", "--checks", "248",
            "--viewports", "9", "--script", "scripts/mf-layout-audit.mjs", "--write")
    assert r.returncode == 0, r.stderr
    assert r.stdout.startswith("VERDICT: PASS 248/248 checks (9 viewports)")
    body = (art(app) / "09-testing" / "layout-results.md").read_text()
    assert "VERDICT: PASS 248/248 checks" in body
    assert mf.VERDICT_RE.search(body)


def test_verdict_command_records_failures_and_exits_nonzero(app: Path) -> None:
    run(app, "init")
    r = run(app, "verdict", "--results", "interaction-results.md", "--checks", "22",
            "--fail", "2", "--script", "scripts/mf-interact.mjs")
    assert r.returncode == 1
    assert "VERDICT: FAIL 20/22 checks" in r.stdout


def test_verdict_command_refuses_unreproducible_claims(app: Path) -> None:
    run(app, "init")
    for args in (["--results", "layout-results.md", "--checks", "10", "--script", "it looked fine"],
                 ["--results", "layout-results.md", "--checks", "0", "--script", "a.mjs"],
                 ["--results", "test-summary.md", "--checks", "5", "--script", "a.mjs"]):
        assert run(app, "verdict", *args).returncode == 2


def test_verdict_command_refuses_a_second_verdict(app: Path) -> None:
    run(app, "init")
    base = ["--results", "layout-results.md", "--checks", "10", "--script", "a.mjs", "--write"]
    assert run(app, "verdict", *base).returncode == 0
    r = run(app, "verdict", *base)
    assert r.returncode == 1 and "already has a verdict" in r.stderr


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
