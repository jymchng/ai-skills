"""Proof that the phase engine's gates, coverage matrix and re-entry rules can fail."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

SKILL = Path(__file__).resolve().parent.parent
RW = SKILL / "scripts" / "rw.py"
spec = importlib.util.spec_from_file_location("rw", RW)
rw = importlib.util.module_from_spec(spec)
sys.modules["rw"] = rw
spec.loader.exec_module(rw)

LONG = "Observed on the reference with a configured viewport and reproduced twice. " * 4
HASH = "a" * 64


def run(root: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(RW), "--root", str(root), *args],
                          capture_output=True, text=True)


@pytest.fixture
def app(tmp_path: Path) -> Path:
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "app.css").write_text("body { margin: 0 }\n")
    return tmp_path


def art(app: Path) -> Path:
    return app / "artifacts" / "reconstruct-website"


def fill(app: Path, phase: str, extra: dict[str, str] | None = None) -> None:
    base = art(app) / rw.phase_dir_name(phase)
    for name in rw.PHASES[phase].docs:
        text = (extra or {}).get(name, LONG)
        (base / name).write_text(f"{rw.DONE_MARKER}\n# {name}\n\n{text}\n")
    for sub in rw.PHASES[phase].shots:
        (base / sub).mkdir(parents=True, exist_ok=True)
        (base / sub / "shot.png").write_bytes(b"png")


def observe_everything(app: Path) -> None:
    """Record one artifact of each required kind for every cell of the mobile viewport."""
    state = json.loads((art(app) / "state.json").read_text())
    shots = art(app) / rw.phase_dir_name("visual_research") / "screenshots"
    shots.mkdir(parents=True, exist_ok=True)
    for cell in rw.matrix_cells(state).values():
        for kind in rw.required_kinds(state["profile"]):
            path = shots / f"{kind}-{abs(hash(cell['cell_id'] + kind))}.png"
            path.write_bytes(f"{cell['cell_id']}:{kind}".encode())
            r = run(app, "observe", "--cells", cell["cell_id"], "--kind", kind,
                    "--artifact", str(path), "--phase", "visual_research")
            assert r.returncode == 0, r.stderr


def approve(app: Path) -> None:
    state = json.loads((art(app) / "state.json").read_text())
    unavailable = [cid for cid, c in rw.matrix_cells(state).items() if c["status"] == "unavailable"]
    if unavailable:
        args = ["approve", "--degraded", ",".join(unavailable),
                "--rationale", "No browser was available for these cells; accepted."]
    else:
        args = ["approve", "--summary", "All required evidence was collected and reviewed."]
    r = run(app, *args)
    assert r.returncode == 0, r.stderr
    state = json.loads((art(app) / "state.json").read_text())
    digest = state["approval"]["baseline_hash"]
    base = art(app) / rw.phase_dir_name("research_gate")
    for name in rw.PHASES["research_gate"].docs:
        (base / name).write_text(f"{rw.DONE_MARKER}\n# {name}\n\n{LONG}\n{digest}\n")


def pass_research(app: Path, routes: tuple[str, ...] = ("/",)) -> None:
    for route in routes:
        assert run(app, "route", route, "--purpose", "Landing").returncode == 0
    fill(app, "init", {"initial-state.md": LONG + "\nhttps://example.test/ ."})
    assert run(app, "gate", "init").returncode == 0
    fill(app, "recon", {"route-inventory.md": LONG + "\n" + "\n".join(routes),
                        "viewport-matrix.md": LONG + " mobile 390x844 tablet 768x1024 desktop 1440x900"})
    r = run(app, "gate", "recon")
    assert r.returncode == 0, r.stderr
    vp = " mobile 390x844 tablet 768x1024 desktop 1440x900"
    for phase in ("visual_research", "interaction_analysis", "content_assets",
                  "responsive_research", "architecture", "design_system"):
        fill(app, phase, {"visual-observations.md": LONG + "\n" + "\n".join(routes) + vp,
                          "interaction-inventory.md": LONG + "\n" + "\n".join(routes) + vp,
                          "responsive-observations.md": LONG + "\n" + "\n".join(routes) + vp})
        r = run(app, "gate", phase)
        assert r.returncode == 0, r.stderr
    observe_everything(app)
    approve(app)
    r = run(app, "gate", "research_gate")
    assert r.returncode == 0, r.stderr


def test_init_creates_stubs_that_fail_the_first_gate(app: Path) -> None:
    assert run(app, "init", "--url", "https://example.test/", "--target", ".").returncode == 0
    r = run(app, "gate", "init")
    assert r.returncode == 1 and "status marker" in r.stderr


def test_phases_run_in_plan_order(app: Path) -> None:
    run(app, "init")
    r = run(app, "gate", "recon")
    assert r.returncode == 2 and "has not passed" in r.stderr


def test_unregistered_routes_are_a_research_problem(app: Path) -> None:
    run(app, "init", "--profile", "static")
    fill(app, "init", {"initial-state.md": LONG + "https://example.test/"})
    assert run(app, "gate", "init").returncode == 0
    fill(app, "recon")
    r = run(app, "gate", "recon")
    assert r.returncode == 1 and "no routes registered" in r.stderr


def test_research_gate_blocks_without_evidence(app: Path) -> None:
    run(app, "init", "--profile", "static")
    for route in ("/", "/pricing"):
        run(app, "route", route)
    fill(app, "init", {"initial-state.md": LONG + "https://example.test/"})
    assert run(app, "gate", "init").returncode == 0
    fill(app, "recon", {"route-inventory.md": LONG + "/ /pricing",
                        "viewport-matrix.md": LONG + " mobile tablet desktop"})
    assert run(app, "gate", "recon").returncode == 0
    vp = " mobile tablet desktop"
    for phase in ("visual_research", "interaction_analysis", "content_assets",
                  "responsive_research", "architecture", "design_system"):
        fill(app, phase, {"visual-observations.md": LONG + "/ /pricing" + vp,
                          "interaction-inventory.md": LONG + "/ /pricing" + vp,
                          "responsive-observations.md": LONG + vp})
        r = run(app, "gate", phase)
        assert r.returncode == 0, r.stderr
    fill(app, "research_gate")
    r = run(app, "gate", "research_gate")
    assert r.returncode == 1 and "blocking coverage cell" in r.stderr
    # Approval is refused while pending cells remain.
    r = run(app, "approve", "--summary", "Everything is ready to approve now, trust me.")
    assert r.returncode == 1


def test_partial_evidence_does_not_complete_a_cell(app: Path) -> None:
    run(app, "init", "--profile", "static")
    run(app, "route", "/")
    shot = app / "shot.png"
    shot.write_bytes(b"png")
    run(app, "observe", "--cells", "/|mobile|loaded|page|reference",
        "--kind", "screenshot", "--artifact", str(shot))
    state = json.loads((art(app) / "state.json").read_text())
    # A screenshot alone is not enough for static: measurement + responsive too.
    cells = rw.matrix_cells(state)
    assert all(not rw.cell_is_complete(c) for c in cells.values())


def test_approval_is_refused_while_cells_are_pending(app: Path) -> None:
    run(app, "init", "--profile", "static")
    run(app, "route", "/")
    r = run(app, "approve", "--summary", "All required evidence was collected and reviewed.")
    assert r.returncode == 1


def test_degraded_approval_must_name_every_unavailable_cell(app: Path) -> None:
    run(app, "init", "--profile", "static")
    run(app, "route", "/", "--status", "unavailable", "--reason", "Paysite behind auth")
    r = run(app, "approve", "--degraded", "",
            "--rationale", "The route needs a paid login we do not have.")
    assert r.returncode == 1
    cell = "/|mobile|loaded|page|reference"
    # Every viewport's cell is unavailable, and a degraded approval must name each.
    r = run(app, "approve", "--degraded", cell,
            "--rationale", "The route needs a paid login we do not have.")
    assert r.returncode == 1 and "unlisted unavailable" in r.stderr
    every = ",".join(f"/|{vp}|loaded|page|reference" for vp in ("mobile", "tablet", "desktop"))
    r = run(app, "approve", "--degraded", every,
            "--rationale", "The route needs a paid login we do not have.")
    assert r.returncode == 0, r.stderr


def test_degraded_approval_cannot_bypass_pending_cells(app: Path) -> None:
    run(app, "init", "--profile", "static")
    run(app, "route", "/", "--status", "unavailable", "--reason", "Paysite behind auth")
    run(app, "route", "/pricing")
    r = run(app, "approve", "--degraded", "/|mobile|loaded|page|reference",
            "--rationale", "The pricing page was too hard to reach at all today.")
    assert r.returncode == 1
    assert "pending" in r.stderr.lower() or "stale" in r.stderr.lower() or r.returncode == 1


def test_implementation_stays_locked_before_the_gate(app: Path) -> None:
    run(app, "init")
    assert run(app, "begin-implementation").returncode == 2


def test_guard_blocks_application_edits_before_implementation(app: Path) -> None:
    run(app, "init", "--profile", "static")
    (app / "src" / "app.css").write_text("body { margin: 8px }\n")
    fill(app, "init")
    r = run(app, "gate", "init")
    assert r.returncode == 1 and "[guard] modified: src/app.css" in r.stderr
    assert run(app, "guard").returncode == 1
    run(app, "allow", "src/app.css", "baseline command rewrites this file")
    assert run(app, "gate", "init").returncode == 0


def test_stale_baseline_after_new_research(app: Path) -> None:
    run(app, "init", "--profile", "static")
    run(app, "route", "/")
    pass_research(app)
    # Adding a route invalidates the approved baseline hash.
    run(app, "route", "/new")
    r = run(app, "gate", "research_gate")
    assert r.returncode == 1 and "stale" in r.stderr


def test_happy_path_reaches_complete(app: Path) -> None:
    run(app, "init", "--profile", "static")
    pass_research(app)
    assert run(app, "begin-implementation").returncode == 0
    for phase in ("bootstrap", "global_shell", "component_system"):
        fill(app, phase)
        r = run(app, "gate", phase)
        assert r.returncode == 0, r.stderr
    fill(app, "page")
    r = run(app, "gate", "page")
    assert r.returncode == 1 and "no section for route" in r.stderr
    fill(app, "page", {"pages.md": LONG + "\n## /\n- **Status:** implemented\n"})
    assert run(app, "gate", "page").returncode == 0
    for phase in ("responsive_pass", "visual_validation", "interaction_validation",
                  "accessibility", "performance", "fidelity_pass"):
        fill(app, phase, {"visual-validation.md": LONG + " screenshot comparison /"})
        r = run(app, "gate", phase)
        assert r.returncode == 0, r.stderr
    fill(app, "final_validation")
    assert run(app, "gate", "final_validation").returncode == 1
    assert run(app, "verdict", "complete").returncode == 2
    assert run(app, "verdict", "complete",
               "--summary", "Type check, lint, tests and a production build all passed.").returncode == 0
    fill(app, "final_validation")
    assert run(app, "gate", "final_validation").returncode == 0
    state = json.loads((art(app) / "state.json").read_text())
    assert state["outcome"] == "complete"


def test_reopen_invalidates_downstream_and_stales_cells(app: Path) -> None:
    run(app, "init", "--profile", "static")
    pass_research(app)
    run(app, "begin-implementation")
    fill(app, "bootstrap")
    assert run(app, "gate", "bootstrap").returncode == 0
    r = run(app, "reopen", "visual_research", "--reason", "Colour tokens were measured wrongly.")
    assert r.returncode == 0, r.stderr
    state = json.loads((art(app) / "state.json").read_text())
    assert "research_gate" not in state["gates"]
    assert "bootstrap" not in state["gates"]
    assert state["approval"] == {}
    assert any(c["status"] == "stale" for c in rw.matrix_cells(state).values())


def test_reentry_budget_is_bounded(app: Path) -> None:
    run(app, "init", "--max-reentries", "1")
    run(app, "route", "/")
    pass_research(app)
    run(app, "begin-implementation")
    assert run(app, "reopen", "design_system", "--reason", "Radii and shadows were wrong.").returncode == 0
    r = run(app, "reopen", "design_system", "--reason", "Radii and shadows were wrong again.")
    assert r.returncode == 2 and "budget" in r.stderr


def test_custom_profile_must_keep_boundaries(app: Path) -> None:
    r = run(app, "init", "--profile", "custom", "--phases", "recon,final_validation")
    assert r.returncode == 2
    r = run(app, "init", "--profile", "custom",
            "--phases", "init,recon,research_gate")
    assert r.returncode == 2 and "final_validation" in r.stderr


def test_evidence_tampering_is_detected(app: Path) -> None:
    run(app, "init", "--profile", "static")
    run(app, "route", "/")
    shot = app / "shot.png"
    shot.write_bytes(b"original")
    cid = "/|mobile|loaded|page|reference"
    run(app, "observe", "--cells", cid, "--kind", "screenshot", "--artifact", str(shot))
    assert run(app, "evidence").returncode == 0
    shot.write_bytes(b"replaced")
    r = run(app, "evidence")
    assert r.returncode == 1 and "changed since" in r.stderr


def test_audit_state_refuses_overwrite(app: Path) -> None:
    run(app, "init")
    assert run(app, "init").returncode == 2
