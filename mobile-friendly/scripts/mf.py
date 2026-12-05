#!/usr/bin/env python3
"""Artefact scaffolder, phase-gate checker and change guard for the /mobile-friendly skill.

Standard library only. Every phase of the skill writes documents under one artefact
directory (default ``artifacts/mobile-friendly``); this tool makes the phase order
enforceable and the run resumable from disk:

    mf.py init [--scope TEXT] [--audit-only]   create the artefact tree, stubs, state and snapshot
    mf.py status                               which gates passed, what to do next
    mf.py gate N                               check gate N (0-11); record it when it passes
    mf.py guard                                fail if application code changed before implementation
    mf.py allow GLOB REASON                    record a path that tooling may legitimately touch
    mf.py begin-implementation                 re-verify gates 0-7, then unlock Phase 8
    mf.py verdict --results F --checks N --script S   print/write the VERDICT line for F

Exit status: 0 success, 1 a check failed, 2 the request was refused or misused.
"""

from __future__ import annotations

import argparse
import datetime as dt
import fnmatch
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
TEMPLATES = SKILL_DIR / "templates"
DEFAULT_ARTIFACTS = "artifacts/mobile-friendly"
TODO_MARKER = "<!-- mf:status=TODO -->"
DONE_MARKER = "<!-- mf:status=DONE -->"
MARKER_RE = re.compile(r"<!--\s*mf:status=(\w+)\s*-->")
MIN_BODY_CHARS = 200
HASH_LIMIT = 5 * 1024 * 1024
SKIP_DIRS = {".git", "node_modules", ".venv", "__pycache__", ".next", ".nuxt", ".svelte-kit",
             "dist", "build", ".turbo", ".cache", ".pytest_cache", "coverage"}

# --------------------------------------------------------------------------- #
# The contract: what each phase must leave on disk.
# --------------------------------------------------------------------------- #

# phase -> (directory, [markdown files], [screenshot directories])
LAYOUT: dict[int, tuple[str, list[str], list[str]]] = {
    0: ("00-reconnaissance",
        ["repository-inventory.md", "application-overview.md", "existing-design-system.md",
         "existing-responsive-implementation.md", "baseline-test-results.md"],
        ["baseline-screenshots"]),
    1: ("01-interrogation",
        ["route-inventory.md", "screen-inventory.md", "workflow-inventory.md",
         "component-inventory.md", "desktop-interrogation.md", "mobile-interrogation.md",
         "tablet-interrogation.md", "interaction-findings.md", "accessibility-observations.md",
         "surface-inventory.md"],
        ["screenshots"]),
    2: ("02-findings", ["findings.md", "evidence-index.md", "reproduction-steps.md"],
        ["screenshots"]),
    3: ("03-gap-analysis",
        ["gap-register.md", "severity-assessment.md", "workflow-impact-analysis.md",
         "prioritisation.md"], []),
    4: ("04-enhancement-proposal",
        ["mobile-experience-proposal.md", "navigation-proposal.md", "layout-proposal.md",
         "component-transformation-proposal.md", "enhancement-register.md"], []),
    5: ("05-design-research",
        ["design-system-analysis.md", "component-research.md", "interaction-pattern-research.md",
         "library-evaluation.md", "component-decision-matrix.md", "reference-sources.md"], []),
    6: ("06-mobile-architecture",
        ["responsive-architecture.md", "navigation-architecture.md",
         "component-behaviour-specification.md", "touch-interaction-specification.md",
         "accessibility-specification.md"], []),
    7: ("07-implementation-plan",
        ["implementation-plan.md", "implementation-task-register.md", "acceptance-criteria.md",
         "regression-risk-assessment.md"], []),
    8: ("08-implementation", ["implementation-log.md"], []),
    9: ("09-testing",
        ["layout-results.md", "interaction-results.md", "accessibility-results.md",
         "regression-results.md", "test-summary.md"],
        ["screenshots/before/mobile", "screenshots/before/tablet", "screenshots/before/desktop",
         "screenshots/after/mobile", "screenshots/after/tablet", "screenshots/after/desktop"]),
    10: ("10-final-report", ["reinterrogation.md", "p0-p1-revisit.md"], []),
    11: ("10-final-report", ["mobile-friendly-implementation-report.md"], []),
}

# stub file -> template (templates/<name>) that seeds it; others get a generic stub.
TEMPLATE_FOR = {
    "application-overview.md": "application-inventory.md",
    "mobile-interrogation.md": "mobile-audit.md",
    "surface-inventory.md": "surface-inventory.md",
    "findings.md": "findings.md",
    "gap-register.md": "gap-register.md",
    "enhancement-register.md": "enhancement-register.md",
    "component-decision-matrix.md": "design-research.md",
    "implementation-task-register.md": "task-register.md",
    "mobile-friendly-implementation-report.md": "implementation-report.md",
}

PURPOSE = {
    "repository-inventory.md": "Framework, versions, routing, CSS, tokens, libraries, tests, build.",
    "baseline-test-results.md": "Existing test/build/lint results BEFORE any change; known failures.",
    "existing-design-system.md": "Tokens, type, colour, components, icon set, theme support.",
    "existing-responsive-implementation.md": "Breakpoints, media/container queries, mobile code.",
    "route-inventory.md": "Every route: access level, role, visited? at which viewports.",
    "screen-inventory.md": "Every screen/state: empty, loading, error, long, short.",
    "workflow-inventory.md": "Each user journey, steps, completable at 375px?",
    "component-inventory.md": "Each component class and how it behaves per viewport.",
    "surface-inventory.md": "Every tab/panel/drawer/dialog/popover: opened? scanned inside?",
    "desktop-interrogation.md": "Desktop reference behaviour (the functionality to preserve).",
    "tablet-interrogation.md": "768x1024 and 1024x768 behaviour.",
    "interaction-findings.md": "Taps, scrolling, overlays, keyboard, drag-and-drop observations.",
    "accessibility-observations.md": "Raw a11y observations (focus, names, targets, contrast).",
    "evidence-index.md": "Index: finding ID -> screenshot, source file, repro step.",
    "reproduction-steps.md": "Numbered reproduction steps per finding ID.",
    "severity-assessment.md": "Why each gap has its severity.",
    "workflow-impact-analysis.md": "Which workflows each gap blocks or degrades.",
    "prioritisation.md": "Ordered work list with rationale.",
    "mobile-experience-proposal.md": "Navigation, layout, hierarchy, interaction, overlay strategy.",
    "navigation-proposal.md": "Proposed mobile navigation, justified by this product.",
    "layout-proposal.md": "Page-structure and density strategy per breakpoint.",
    "component-transformation-proposal.md": "Per component: desktop form -> mobile form.",
    "design-system-analysis.md": "What the existing stack already provides.",
    "component-research.md": "Candidates per requirement, with sources.",
    "interaction-pattern-research.md": "Patterns evaluated against this product.",
    "library-evaluation.md": "Candidate libraries scored on a11y, size, fit, maintenance.",
    "reference-sources.md": "URLs of authoritative sources actually consulted.",
    "responsive-architecture.md": "Justified breakpoints and per-range behaviour.",
    "navigation-architecture.md": "Primary/secondary/back/deep-link/active-state rules.",
    "component-behaviour-specification.md": "Explicit mobile behaviour per affected component.",
    "touch-interaction-specification.md": "Targets, gestures, alternatives, feedback.",
    "accessibility-specification.md": "WCAG 2.2 AA obligations for this change.",
    "implementation-plan.md": "Milestones, ordering, dependencies, shared components.",
    "acceptance-criteria.md": "Measurable criteria per ENH ID.",
    "regression-risk-assessment.md": "What could break on desktop or elsewhere.",
    "implementation-log.md": "Modified files/components/routes, new dependencies, limitations.",
    "layout-results.md": "Overflow/clipping/overlap/sticky/safe-area results per viewport.",
    "interaction-results.md": "Per-interaction results including virtual keyboard.",
    "accessibility-results.md": "Automated + manual a11y verification actually performed.",
    "regression-results.md": "Unit/integration/e2e/lint/type/build vs baseline.",
    "test-summary.md": "Viewport matrix, pass/fail counts, limitations.",
    "reinterrogation.md": "Second full interrogation of the changed app.",
    "p0-p1-revisit.md": "Each P0/P1 finding revisited: verified fixed / deferred / open.",
}

VIEWPORTS_INTERROGATION = ["320x568", "375x812", "430x932", "768x1024", "1024x768",
                           "1280x800", "1440x900", "1920x1080"]
VIEWPORTS_TESTING = ["320x568", "375x812", "390x844", "430x932", "768x1024", "1024x768",
                     "1280x800", "1440x900", "1920x1080"]
CATEGORIES = {
    "navigation", "layout", "information architecture", "responsive behaviour",
    "touch interaction", "accessibility", "typography", "visual hierarchy", "content density",
    "forms", "tables and data presentation", "overlays", "scrolling", "performance",
    "feature discoverability", "workflow efficiency", "error handling", "browser compatibility",
    "orientation", "keyboard interaction",
}
FINDING_FIELDS = ["route", "component", "viewport", "category", "severity", "reproducibility",
                  "confidence"]
FINDING_SECTIONS = ["current behaviour", "expected behaviour", "evidence", "user impact"]
GAP_CLASSES = {"critical", "high", "medium", "low", "opportunity"}
REPORT_HEADINGS = ["executive summary", "initial application assessment", "findings summary",
                   "implementation summary", "before-and-after", "test results",
                   "remaining work"]
# Machine-checkable verification lines (see references/verification-harness.md). A results file
# may claim a pass only by quoting what the harness printed, so a prose "verified" cannot stand
# in for a run. `VERDICT: NOT RUN — reason` is the honest alternative and must live in
# limitations.md, never in a results file.
VERDICT_RE = re.compile(r"(?i)VERDICT:\s*(PASS|FAIL|NOT RUN)\b([^\n]*)")
VERDICT_FILES = ["layout-results.md", "interaction-results.md", "regression-results.md"]
# A verdict must name what produced it, so the reader can reproduce the number: either a script
# file, or the project's own runner (`npm test`, `pytest`, `go test ./...`).
SCRIPT_IN_VERDICT = re.compile(r"[\w./@-]+\.(?:mjs|cjs|js|ts|tsx|py|sh)\b")
RUNNER_IN_VERDICT = re.compile(
    r"(?i)\b(?:npm|pnpm|yarn|bun|npx|node|python3?|pytest|tox|nox|make|cargo|go\s+test|"
    r"dotnet|mvn|gradle|playwright|cypress)\b")
# A page is not a screen: code-split panels, drawers and dialogs are not mounted until opened,
# so a per-route scan silently skips them. Phase 1 must enumerate the surfaces it interrogated.
SURFACES_FILE = "surface-inventory.md"

MF_ID = re.compile(r"\bMF-\d{3,}\b")
ENH_ID = re.compile(r"\bENH-\d{3,}\b")
GAP_ID = re.compile(r"\bGAP-\d{3,}\b")


# --------------------------------------------------------------------------- #
# Small helpers
# --------------------------------------------------------------------------- #


class Refused(Exception):
    """The request breaks a workflow rule (exit status 2)."""


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def norm(text: str) -> str:
    """Lower-case and normalise multiplication signs so '375 × 812' == '375x812'."""
    text = text.lower().replace("×", "x").replace("✕", "x")
    return re.sub(r"(\d+)\s*x\s*(\d+)", r"\1x\2", text)


def body_text(raw: str) -> str:
    """File text without HTML comments (stub guidance, markers) and heading-only lines."""
    no_comments = re.sub(r"<!--.*?-->", "", raw, flags=re.S)
    lines = [ln for ln in no_comments.splitlines() if ln.strip() and not ln.lstrip().startswith("#")]
    return "\n".join(lines)


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def read_clean(path: Path) -> str:
    """File text with HTML comments removed: examples and guidance never count as content."""
    return re.sub(r"<!--.*?-->", "", read(path), flags=re.S)


def table_rows(text: str) -> list[dict[str, str]]:
    """Parse every markdown table in ``text`` into dicts keyed by lower-cased header."""
    rows: list[dict[str, str]] = []
    header: list[str] | None = None
    for line in text.splitlines():
        if not line.strip().startswith("|"):
            header = None
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        # A markdown separator row is all dash-runs (`|---|:---:|`); templates also use the
        # single-dash form, so accept one or more rather than two or more.
        if all(re.fullmatch(r":?-+:?", c) for c in cells if c):
            continue
        if header is None:
            header = [c.lower() for c in cells]
            continue
        rows.append(dict(zip(header, cells, strict=False)))
    return rows


# --------------------------------------------------------------------------- #
# State
# --------------------------------------------------------------------------- #


class Run:
    def __init__(self, root: Path, artifacts: str) -> None:
        self.root = root.resolve()
        self.rel = artifacts.strip("/")
        self.dir = self.root / self.rel
        self.state_path = self.dir / "state.json"
        self.snapshot_path = self.dir / ".snapshot.json"

    def exists(self) -> bool:
        return self.state_path.is_file()

    def load(self) -> dict:
        if not self.exists():
            raise Refused(f"no run at {self.dir}; start with `mf.py init`")
        return json.loads(read(self.state_path))

    def save(self, state: dict) -> None:
        self.state_path.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n")

    def phase_dir(self, phase: int) -> Path:
        return self.dir / LAYOUT[phase][0]


# --------------------------------------------------------------------------- #
# Snapshot / guard: nothing outside the artefact dir may change before Phase 8
# --------------------------------------------------------------------------- #


def tracked_files(root: Path, artifacts_rel: str) -> list[str]:
    try:
        out = subprocess.run(
            ["git", "-C", str(root), "ls-files", "-co", "--exclude-standard", "-z"],
            capture_output=True, check=True, timeout=60,
        ).stdout.decode("utf-8", "replace")
        names = [n for n in out.split("\0") if n]
    except (OSError, subprocess.SubprocessError):
        names = []
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
            for fn in filenames:
                names.append(os.path.relpath(os.path.join(dirpath, fn), root))
    prefix = artifacts_rel + "/"
    return sorted(n for n in names if not n.startswith(prefix) and (root / n).is_file())


def fingerprint(path: Path) -> str:
    st = path.stat()
    if st.st_size > HASH_LIMIT:
        return f"size:{st.st_size}:{st.st_mtime_ns}"
    return hashlib.sha256(path.read_bytes()).hexdigest()


def take_snapshot(run: Run) -> dict[str, str]:
    return {n: fingerprint(run.root / n) for n in tracked_files(run.root, run.rel)}


def guard(run: Run, state: dict) -> list[str]:
    """Return application files changed since the snapshot, minus recorded allowances."""
    if not run.snapshot_path.is_file():
        return [f"{run.snapshot_path.name} is missing; the baseline cannot be verified"]
    before = json.loads(read(run.snapshot_path))
    after = take_snapshot(run)
    allowed = [a["glob"] for a in state.get("allowed", [])]
    changed = []
    for name in sorted(set(before) | set(after)):
        if before.get(name) != after.get(name) and not any(
            fnmatch.fnmatch(name, g) for g in allowed
        ):
            kind = "added" if name not in before else "removed" if name not in after else "modified"
            changed.append(f"{kind}: {name}")
    return changed


# --------------------------------------------------------------------------- #
# Gate checks. Each returns a list of problems; empty means the gate passes.
# --------------------------------------------------------------------------- #


def check_files(run: Run, phase: int) -> list[str]:
    _, files, shots = LAYOUT[phase]
    base = run.phase_dir(phase)
    problems: list[str] = []
    for name in files:
        path = base / name
        if not path.is_file():
            problems.append(f"missing {path.relative_to(run.root)}")
            continue
        raw = read(path)
        m = MARKER_RE.search(raw)
        if m is None or m.group(1).upper() != "DONE":
            problems.append(f"{path.relative_to(run.root)}: status marker is not "
                            f"`{DONE_MARKER}` (still a stub, or the marker was deleted)")
        elif len(body_text(raw)) < MIN_BODY_CHARS:
            problems.append(f"{path.relative_to(run.root)}: under {MIN_BODY_CHARS} characters of "
                            "real content; write it up or state the limitation in full")
    for sub in shots:
        d = base / sub
        waived = (d / "limitations.md").is_file() and len(body_text(read(d / "limitations.md"))) >= 40
        has_file = d.is_dir() and any(
            p.is_file() and p.name not in {".gitkeep", "limitations.md"} for p in d.rglob("*")
        )
        if not (has_file or waived):
            problems.append(f"{d.relative_to(run.root)}: no screenshots; add them, or write "
                            "limitations.md in that directory saying why none could be captured")
    return problems


def combined(run: Run, phase: int) -> str:
    base = run.phase_dir(phase)
    return "\n".join(read_clean(base / n) for n in LAYOUT[phase][1] if (base / n).is_file())


def check_viewports(text: str, required: list[str], where: str, waiver: Path) -> list[str]:
    if waiver.is_file() and len(body_text(read(waiver))) >= 40:
        return []
    low = norm(text)
    missing = [v for v in required if v not in low]
    return [f"{where}: viewport(s) never mentioned: {', '.join(missing)} "
            f"(cover them, or document why not in {waiver.name})"] if missing else []


def check_verdicts(run: Run, phase: int) -> list[str]:
    """Require a machine-checkable VERDICT line in the results files of ``phase``.

    A results file made only of prose cannot fail, so it keeps claiming success after a
    regression. The verdict line can only be produced by a harness that ran, and it names the
    script that produced it, which is what a reviewer needs to reproduce the numbers.
    """
    base = run.phase_dir(phase)
    problems: list[str] = []
    for name in VERDICT_FILES:
        path = base / name
        if not path.is_file():
            continue  # check_files reports absence
        text = read_clean(path)
        if any(m.group(1).upper() == "NOT RUN" for m in VERDICT_RE.finditer(text)):
            problems.append(f"{name}: `VERDICT: NOT RUN` belongs in limitations.md, not in a "
                            "results file")
            continue
        matters = list(VERDICT_RE.finditer(text))
        if not matters:
            problems.append(f"{name}: no machine-checkable `VERDICT: PASS <n>/<n> checks ...` line. "
                            "Quote what the harness printed (see references/verification-harness.md); "
                            "a prose claim is not a test")
            continue
        for m in matters:
            status, rest = m.group(1).upper(), m.group(2)
            if status == "FAIL":
                problems.append(f"{name}: records a failing harness (`VERDICT: FAIL{rest}`); fix "
                                "the defect or defer it explicitly before the gate passes")
            elif not re.search(r"\d+\s*/\s*\d+", rest):
                problems.append(f"{name}: `VERDICT: {status}{rest}` needs a check count "
                                "(`PASS 248/248 checks (9 viewports)`) so the reader can tell "
                                "how much was actually exercised")
            elif not (SCRIPT_IN_VERDICT.search(rest) or RUNNER_IN_VERDICT.search(rest)):
                problems.append(f"{name}: `VERDICT: {status}{rest}` must name the script that "
                                "produced it, so the run can be reproduced")
    return problems


def surface_rows(run: Run) -> list[dict[str, str]]:
    """Rows of the Phase 1 surface inventory (empty if the file is absent or has no rows)."""
    path = run.phase_dir(1) / SURFACES_FILE
    if not path.is_file():
        return []
    return [r for r in table_rows(read_clean(path))
            if (r.get("key") or r.get("id") or "").strip()]


def check_surfaces(run: Run) -> list[str]:
    """Phase 1: every non-default surface must be opened and scanned.

    Code-split surfaces are not mounted until opened, so a per-route assertion never sees
    them (nine unnamed icon buttons hid behind exactly this). The inventory is the checklist
    that makes the enumeration reviewable.
    """
    path = run.phase_dir(1) / SURFACES_FILE
    if not path.is_file():
        return []
    text = read_clean(path)
    if "No surfaces:" in text and not surface_rows(run):
        return []
    rows = surface_rows(run)
    if not rows:
        return [f"{SURFACES_FILE}: no `| Key | Surface | ...` rows; enumerate every surface you "
                "opened, or write `No surfaces:` with the evidence behind it"]
    problems: list[str] = []
    seen: set[str] = set()
    for r in rows:
        key = (r.get("key") or r.get("id") or "").strip()
        if key in seen:
            problems.append(f"{SURFACES_FILE}: key {key!r} appears twice; keys identify a surface "
                            "in the Phase 9 results, so they must be unique")
        seen.add(key)
        if not re.match(r"^[a-z0-9][a-z0-9-]*$", key):
            problems.append(f"{SURFACES_FILE}: key {key!r} is not stable kebab-case "
                            "(lower-case letters, digits, hyphens); it is matched in Phase 9")
        if not (r.get("surface") or "").strip():
            problems.append(f"{SURFACES_FILE}: {key}: Surface (the human name) is empty")
        opened = (r.get("opened") or "").lower()
        if not re.match(r"(yes|y|true|\u2713)", opened):
            problems.append(f"{SURFACES_FILE}: {key}: Opened is {opened!r}; open it and scan "
                            "inside it, or record why not in 01-interrogation/limitations.md")
        if len((r.get("scanned") or "").strip()) < 10:
            problems.append(f"{SURFACES_FILE}: {key}: Scanned must name what was asserted inside "
                            "the surface (geometry, names, targets, hit-tests), not be empty")
    return problems


def check_surface_coverage(run: Run, phase: int) -> list[str]:
    """Phase 9/10: the results must mention every surface the Phase 1 inventory opened."""
    rows = surface_rows(run)
    if not rows:
        return []
    text = norm(combined(run, phase) if phase != 10 else
                "\n".join(read_clean(p) for p in sorted(run.phase_dir(10).glob("*.md"))))
    missing = [key for key in ((r.get("key") or "").strip() for r in rows)
               if key and key not in text]
    return [f"phase {phase} results never mention surface(s): {', '.join(missing)}. Every "
            f"surface in {SURFACES_FILE} is re-tested after implementation; name its key in the "
            "results (or move it to Deferred with a reason)"] if missing else []


def parse_findings(text: str) -> dict[str, dict]:
    """Split findings.md into {MF-id: {'fields': {...}, 'sections': {...}, 'title': str}}."""
    found: dict[str, dict] = {}
    parts = re.split(r"(?m)^##\s+(?=MF-\d)", text)[1:]
    for part in parts:
        head, _, rest = part.partition("\n")
        m = MF_ID.search(head)
        if not m:
            continue
        fields = {}
        for fm in re.finditer(r"(?mi)^\s*[-*]\s*([A-Za-z ]+?):\s*(.+?)\s*$", rest):
            fields.setdefault(fm.group(1).strip().lower(), fm.group(2).strip())
        sections: dict[str, str] = {}
        for sm in re.finditer(r"(?ms)^###\s+(.+?)\s*\n(.*?)(?=^###\s|\Z)", rest):
            key = sm.group(1).strip().lower().replace("behavior", "behaviour")
            sections[key] = sm.group(2).strip()
        found[m.group(0)] = {"title": head.strip(), "fields": fields, "sections": sections}
    return found


def severity_of(finding: dict) -> str:
    m = re.search(r"P[0-3]", finding["fields"].get("severity", "").upper())
    return m.group(0) if m else ""


def load_findings(run: Run) -> dict[str, dict]:
    path = run.phase_dir(2) / "findings.md"
    return parse_findings(read_clean(path)) if path.is_file() else {}


def gate_0(run: Run) -> list[str]:
    return check_files(run, 0)


def gate_1(run: Run) -> list[str]:
    problems = check_files(run, 1)
    base = run.phase_dir(1)
    problems += check_viewports(combined(run, 1), VIEWPORTS_INTERROGATION,
                                "01-interrogation", base / "limitations.md")
    problems += check_surfaces(run)
    return problems


def gate_2(run: Run) -> list[str]:
    problems = check_files(run, 2)
    findings = load_findings(run)
    path = run.phase_dir(2) / "findings.md"
    if not findings:
        if path.is_file() and "no findings:" not in read_clean(path).lower():
            problems.append("findings.md has no `## MF-001 — title` entries (if truly none, write "
                            "`No findings:` followed by the evidence that supports that)")
        return problems
    for fid, f in findings.items():
        for field in FINDING_FIELDS:
            if not f["fields"].get(field):
                problems.append(f"{fid}: missing `- {field.title()}:` line")
        sev = f["fields"].get("severity", "").upper()
        if not re.match(r"P[0-3]\b", sev):
            problems.append(f"{fid}: severity must start with P0, P1, P2 or P3, got {sev!r}")
        cat = f["fields"].get("category", "").lower()
        if cat and cat not in CATEGORIES:
            problems.append(f"{fid}: category {cat!r} is not one of the defined categories")
        conf = f["fields"].get("confidence", "").lower()
        if conf and not re.match(r"(high|medium|low)\b", conf):
            problems.append(f"{fid}: confidence must be High, Medium or Low")
        for section in FINDING_SECTIONS:
            if len(f["sections"].get(section, "")) < 10:
                problems.append(f"{fid}: missing or empty `### {section.title()}` section")
        ev = f["sections"].get("evidence", "")
        if not re.search(r"(?i)(screenshot|source|repro|log|trace)\w*\s*:", ev):
            problems.append(f"{fid}: Evidence needs a `Screenshot:` or `Source:` reference")
    idx = run.phase_dir(2) / "evidence-index.md"
    if idx.is_file():
        missing = [fid for fid in findings if fid not in read_clean(idx)]
        if missing:
            problems.append(f"evidence-index.md omits: {', '.join(missing)}")
    return problems


def gate_3(run: Run) -> list[str]:
    problems = check_files(run, 3)
    reg = run.phase_dir(3) / "gap-register.md"
    findings = load_findings(run)
    if not reg.is_file():
        return problems
    text = read_clean(reg)
    rows = [r for r in table_rows(text) if any(GAP_ID.search(v) for v in r.values())]
    if not rows and findings:
        problems.append("gap-register.md has no `| GAP-001 | ...` table rows")
    for r in rows:
        blob = " ".join(r.values())
        gid = GAP_ID.search(blob).group(0)  # type: ignore[union-attr]
        refs = set(MF_ID.findall(blob))
        if not refs:
            problems.append(f"{gid}: cites no MF finding (evidence over assumptions)")
        unknown = refs - set(findings)
        if unknown:
            problems.append(f"{gid}: cites unknown finding(s) {', '.join(sorted(unknown))}")
        cls = next((v.lower() for v in r.values() if v.lower() in GAP_CLASSES), None)
        if cls is None:
            problems.append(f"{gid}: no classification (Critical/High/Medium/Low/Opportunity)")
    unaccounted = [fid for fid in findings if fid not in text]
    if unaccounted:
        problems.append("findings not in gap-register.md (map to a gap or write "
                        f"`Not a gap: MF-xxx — reason`): {', '.join(unaccounted)}")
    return problems


def gate_4(run: Run) -> list[str]:
    problems = check_files(run, 4)
    reg = run.phase_dir(4) / "enhancement-register.md"
    findings = load_findings(run)
    if not reg.is_file():
        return problems
    text = read_clean(reg)

    def deferred(fid: str) -> bool:
        return bool(re.search(rf"(?i)deferred:.*{fid}|{fid}.*deferred", text))

    rows = [r for r in table_rows(text) if any(ENH_ID.search(v) for v in r.values())]
    # An empty register is legitimate only when every finding is explicitly deferred.
    if not rows and any(not deferred(fid) for fid in findings):
        problems.append("enhancement-register.md has no `| ENH-001 | ...` table rows")
    for r in rows:
        blob = " ".join(r.values())
        eid = ENH_ID.search(blob).group(0)  # type: ignore[union-attr]
        refs = set(MF_ID.findall(blob))
        if not refs:
            problems.append(f"{eid}: references no finding ID (no enhancement without a finding)")
        unknown = refs - set(findings)
        if unknown:
            problems.append(f"{eid}: references unknown finding(s) {', '.join(sorted(unknown))}")
    covered = set(MF_ID.findall(" ".join(" ".join(r.values()) for r in rows)))
    for fid, f in findings.items():
        if severity_of(f) in {"P0", "P1"} and fid not in covered:
            if not deferred(fid):
                problems.append(f"{fid} (P0/P1) has no enhancement and is not marked "
                                f"`Deferred: {fid} — reason`")
    return problems


def gate_5(run: Run) -> list[str]:
    problems = check_files(run, 5)
    src = run.phase_dir(5) / "reference-sources.md"
    if src.is_file():
        t = read(src)
        if not re.search(r"https?://", t) and "no web access" not in t.lower():
            problems.append("reference-sources.md lists no URL (if research tools were "
                            "unavailable, say `No web access:` and what was relied on instead)")
    return problems


def gate_6(run: Run) -> list[str]:
    return check_files(run, 6)


def enh_ids(run: Run) -> set[str]:
    reg = run.phase_dir(4) / "enhancement-register.md"
    return set(ENH_ID.findall(read_clean(reg))) if reg.is_file() else set()


def gate_7(run: Run) -> list[str]:
    problems = check_files(run, 7)
    base = run.phase_dir(7)
    enh = enh_ids(run)
    for name in ("acceptance-criteria.md", "implementation-task-register.md"):
        p = base / name
        if p.is_file():
            missing = sorted(e for e in enh if e not in read_clean(p))
            if missing:
                problems.append(f"{name} does not cover: {', '.join(missing)}")
    return problems


def task_rows(run: Run) -> list[dict[str, str]]:
    p = run.phase_dir(7) / "implementation-task-register.md"
    return [r for r in table_rows(read_clean(p)) if re.match(r"T-\d+", r.get("id", ""))] if p.is_file() else []


def gate_8(run: Run) -> list[str]:
    problems = check_files(run, 8)
    rows = task_rows(run)
    if not rows:
        problems.append("implementation-task-register.md has no `| T-001 | ...` rows")
    for r in rows:
        status = r.get("status", "").lower()
        if not re.match(r"(done|deferred)", status):
            problems.append(f"{r.get('id')}: status {status!r}; must be Done or Deferred "
                            "(with a reason in Notes) to close Phase 8")
        elif status.startswith("deferred") and len(r.get("notes", "")) < 10:
            problems.append(f"{r.get('id')}: Deferred without a reason in Notes")
    return problems


def gate_9(run: Run) -> list[str]:
    problems = check_files(run, 9)
    summary = run.phase_dir(9) / "test-summary.md"
    if summary.is_file():
        problems += check_viewports(read_clean(summary), VIEWPORTS_TESTING, "test-summary.md",
                                    run.phase_dir(9) / "limitations.md")
    problems += check_verdicts(run, 9)
    problems += check_surface_coverage(run, 9)
    return problems


def gate_10(run: Run) -> list[str]:
    problems = check_files(run, 10)
    rv = run.phase_dir(10) / "p0-p1-revisit.md"
    if rv.is_file():
        text = read_clean(rv)
        for fid, f in load_findings(run).items():
            if severity_of(f) in {"P0", "P1"} and fid not in text:
                problems.append(f"p0-p1-revisit.md does not revisit {fid}")
    problems += check_surface_coverage(run, 10)
    return problems


def gate_11(run: Run) -> list[str]:
    problems = check_files(run, 11)
    rep = run.phase_dir(11) / "mobile-friendly-implementation-report.md"
    if rep.is_file():
        low = read_clean(rep).lower()
        missing = [h for h in REPORT_HEADINGS if h not in low]
        if missing:
            problems.append("report lacks section(s): " + ", ".join(missing))
    return problems


GATES = {0: gate_0, 1: gate_1, 2: gate_2, 3: gate_3, 4: gate_4, 5: gate_5, 6: gate_6,
         7: gate_7, 8: gate_8, 9: gate_9, 10: gate_10, 11: gate_11}


# --------------------------------------------------------------------------- #
# Commands
# --------------------------------------------------------------------------- #


def stub(name: str, phase: int) -> str:
    title = name[:-3].replace("-", " ").capitalize()
    tpl = TEMPLATES / TEMPLATE_FOR[name] if name in TEMPLATE_FOR else None
    body = read(tpl) if tpl and tpl.is_file() else (
        f"# {title}\n\n<!-- Purpose: {PURPOSE.get(name, title)} -->\n"
    )
    return f"{TODO_MARKER}\n<!-- Replace TODO with DONE only when this file is complete. -->\n{body}"


def cmd_init(run: Run, args: argparse.Namespace) -> int:
    if run.exists() and not args.force:
        raise Refused(f"{run.dir} already holds a run; resume it with `mf.py status` "
                      "(or pass --force to overwrite the scaffolding, never your findings)")
    run.dir.mkdir(parents=True, exist_ok=True)
    phases = range(0, 8) if args.audit_only else range(0, 12)
    created = 0
    for phase in phases:
        base = run.phase_dir(phase)
        base.mkdir(parents=True, exist_ok=True)
        _, files, shots = LAYOUT[phase]
        for name in files:
            path = base / name
            if not path.exists():  # never clobber work, even with --force
                path.write_text(stub(name, phase))
                created += 1
        for sub in shots:
            (base / sub).mkdir(parents=True, exist_ok=True)
            keep = base / sub / ".gitkeep"
            if not keep.exists():
                keep.write_text("")
    state = {
        "version": 1, "scope": args.scope or "entire application",
        "audit_only": bool(args.audit_only), "created": now(), "gates": {},
        "implementation_started": None, "allowed": [],
    }
    run.save(state)
    run.snapshot_path.write_text(json.dumps(take_snapshot(run), indent=0, sort_keys=True))
    mode = "AUDIT-ONLY (Phases 0-7; application code is locked)" if args.audit_only else "full"
    print(f"initialised {run.rel}/  mode={mode}  scope={state['scope']!r}")
    print(f"created {created} stub files; baseline snapshot of the application written")
    print("next: Phase 0. Fill each stub, flip its marker to DONE, then `mf.py gate 0`.")
    return 0


def passed(state: dict, n: int) -> bool:
    return str(n) in state["gates"]


def next_gate(state: dict) -> int | None:
    last = 7 if state["audit_only"] else 11
    for n in range(0, last + 1):
        if not passed(state, n):
            return n
    return None


def cmd_status(run: Run, _args: argparse.Namespace) -> int:
    state = run.load()
    print(f"scope: {state['scope']}    mode: {'AUDIT-ONLY' if state['audit_only'] else 'full'}")
    last = 7 if state["audit_only"] else 11
    for n in range(0, last + 1):
        g = state["gates"].get(str(n))
        print(f"  gate {n:>2}  {'PASS ' + g['at'] if g else 'open'}")
    nxt = next_gate(state)
    if nxt is None:
        if state["audit_only"]:
            print("audit complete. The application has NOT been made mobile-friendly "
                  "(audit-only mode).")
        else:
            print("all gates passed.")
    else:
        started = state["implementation_started"]
        if nxt == 8 and not started:
            print("next: `mf.py begin-implementation`, then Phase 8.")
        else:
            print(f"next: Phase {nxt} -> `mf.py gate {nxt}`")
    return 0


def cmd_guard(run: Run, _args: argparse.Namespace) -> int:
    state = run.load()
    if state["implementation_started"]:
        print("implementation has started; the guard no longer applies")
        return 0
    changed = guard(run, state)
    if changed:
        print("application files changed before implementation was unlocked:", file=sys.stderr)
        for c in changed:
            print(f"  {c}", file=sys.stderr)
        print("revert them, or record a legitimate tooling side effect with "
              "`mf.py allow GLOB REASON`.", file=sys.stderr)
        return 1
    print("guard ok: no application files changed since init")
    return 0


def cmd_allow(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    if len(args.reason.strip()) < 10:
        raise Refused("give a real reason (it is recorded in state.json)")
    state["allowed"].append({"glob": args.glob, "reason": args.reason, "at": now()})
    run.save(state)
    print(f"allowed {args.glob!r}: {args.reason}")
    return 0


def run_gate(run: Run, state: dict, n: int) -> list[str]:
    """Gate checks, plus the no-application-changes guard for every pre-implementation gate."""
    problems = GATES[n](run)
    if n <= 7:
        problems += [f"[guard] {c}" for c in guard(run, state)]
    return problems


def cmd_gate(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    n = args.n
    if n not in GATES:
        raise Refused("gate must be 0-11")
    if state["audit_only"] and n > 7:
        raise Refused("audit-only mode ends at gate 7: no implementation, testing or "
                      "final-report gates exist in this run")
    for earlier in range(0, n):
        if not passed(state, earlier):
            raise Refused(f"gate {earlier} has not passed; gates are strictly ordered")
    if n >= 8 and not state["implementation_started"]:
        raise Refused("implementation is locked; run `mf.py begin-implementation` first")
    problems = run_gate(run, state, n)
    if problems:
        print(f"GATE {n} FAILED ({len(problems)} problem{'s' * (len(problems) != 1)}):",
              file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    state["gates"][str(n)] = {"at": now()}
    run.save(state)
    print(f"GATE {n} PASSED")
    if state["audit_only"] and n == 7:
        print("audit-only run complete. Report findings and the plan; do NOT claim the "
              "application is now mobile-friendly.")
    return 0


def cmd_begin(run: Run, _args: argparse.Namespace) -> int:
    state = run.load()
    if state["audit_only"]:
        raise Refused("audit-only run: implementation is not permitted. Start a new run "
                      "without --audit-only to implement.")
    for n in range(0, 8):
        if not passed(state, n):
            raise Refused(f"gate {n} has not passed; Phases 0-7 must be complete before "
                          "implementation")
    stale = [f"gate {n}: {p}" for n in range(0, 8) for p in GATES[n](run)]
    if stale:
        print("an earlier gate no longer passes (artefacts edited or reverted):", file=sys.stderr)
        for s in stale:
            print(f"  - {s}", file=sys.stderr)
        return 1
    changed = guard(run, state)
    if changed:
        print("application files changed during Phases 0-7:", file=sys.stderr)
        for c in changed:
            print(f"  {c}", file=sys.stderr)
        return 1
    for phase in range(8, 12):
        base = run.phase_dir(phase)
        base.mkdir(parents=True, exist_ok=True)
        _, files, shots = LAYOUT[phase]
        for name in files:
            if not (base / name).exists():
                (base / name).write_text(stub(name, phase))
        for sub in shots:
            (base / sub).mkdir(parents=True, exist_ok=True)
            (base / sub / ".gitkeep").touch()
    state["implementation_started"] = now()
    run.save(state)
    print("implementation UNLOCKED. Update implementation-task-register.md as you work; "
          "then `mf.py gate 8`.")
    return 0


def cmd_verdict(run: Run, args: argparse.Namespace) -> int:
    """Print the verdict line for a finished harness, and write it into the results file.

    Exists so the line in the artefact comes from the tool rather than from memory: a run that
    cannot produce it did not measure anything.
    """
    if not run.exists():
        raise Refused(f"no run at {run.dir}; start with `mf.py init`")
    name = args.results
    path = run.phase_dir(9) / name
    if name not in VERDICT_FILES:
        raise Refused(f"--results must be one of: {', '.join(VERDICT_FILES)}")
    if args.checks <= 0:
        raise Refused("--checks must be the total your harness actually asserted")
    if not re.search(r"[\w./@-]+\.(?:mjs|cjs|js|ts|tsx|py|sh)\b", args.script) and not \
            RUNNER_IN_VERDICT.search(args.script):
        raise Refused("--script must name the harness (a file) or the runner (`npm test`), so "
                      "the reader can reproduce the number")
    status = "FAIL" if args.fail else "PASS"
    line = f"VERDICT: {status} {args.checks - args.fail}/{args.checks} checks"
    if args.viewports:
        line += f" ({args.viewports} viewports)"
    line += f" — {args.script}"
    print(line)
    if args.write:
        path.parent.mkdir(parents=True, exist_ok=True)
        existing = read_clean(path) if path.is_file() else ""
        if VERDICT_RE.search(existing):
            print(f"{path.name} already has a verdict; replace it by hand rather than appending "
                  "a second one", file=sys.stderr)
            return 1
        marker = MARKER_RE.search(read(path)) if path.is_file() else None
        head = marker.group(0) + "\n" if marker else f"{TODO_MARKER}\n"
        body = read_clean(path) if path.is_file() else f"# {name}\n"
        path.write_text(head + body.rstrip() + "\n\n" + line + "\n")
        print(f"written to {path.relative_to(run.root)}")
    return 1 if args.fail else 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--root", default=".", help="application repository root (default: cwd)")
    ap.add_argument("--artifacts", default=DEFAULT_ARTIFACTS,
                    help=f"artefact directory relative to root (default: {DEFAULT_ARTIFACTS})")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("init")
    p.add_argument("--scope", default="")
    p.add_argument("--audit-only", action="store_true")
    p.add_argument("--force", action="store_true")
    sub.add_parser("status")
    p = sub.add_parser("gate")
    p.add_argument("n", type=int)
    sub.add_parser("guard")
    p = sub.add_parser("allow")
    p.add_argument("glob")
    p.add_argument("reason")
    sub.add_parser("begin-implementation")
    p = sub.add_parser("verdict", help="print/write the VERDICT line a results file must quote")
    p.add_argument("--results", required=True, help="results file in 09-testing/")
    p.add_argument("--checks", type=int, required=True, help="total assertions the harness ran")
    p.add_argument("--fail", type=int, default=0, help="how many of them failed")
    p.add_argument("--viewports", type=int, default=0, help="viewports exercised, if any")
    p.add_argument("--script", required=True, help="harness file or runner command")
    p.add_argument("--write", action="store_true", help="append the line to the results file")
    return ap


COMMANDS = {"init": cmd_init, "status": cmd_status, "gate": cmd_gate, "guard": cmd_guard,
            "allow": cmd_allow, "begin-implementation": cmd_begin, "verdict": cmd_verdict}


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
