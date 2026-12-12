#!/usr/bin/env python3
"""Phase engine for the /reconstruct-website skill.

Standard library only. It turns the reconstruct_site workflow's phase graph,
research coverage gate, evidence manifest and re-entry rules into something the
agent must satisfy on disk, so a reconstruction run is resumable and cannot
silently skip research:

    rw.py init --url URL --target DIR [--profile static|application|production]
    rw.py status                       phase, coverage counts, next action
    rw.py route /path [options]        register a discovered route/surface
    rw.py observe ...                  attach typed evidence to a coverage cell
    rw.py matrix                       coverage matrix summary and blockers
    rw.py approve [--degraded IDS]     pass the hard research gate
    rw.py gate PHASE                   validate one phase's outputs, in order
    rw.py reopen PHASE --reason TEXT   controlled re-entry; stales downstream work
    rw.py guard                        fail if application files changed too early
    rw.py begin-implementation         unlock implementation after the gate
    rw.py verdict complete|blocked     close final_validation
    rw.py allow GLOB REASON            record a legitimate tooling side effect
    rw.py evidence                     verify the evidence manifest hashes

Exit status: 0 success, 1 a check failed, 2 the request was refused or misused.
"""

from __future__ import annotations

import argparse
import dataclasses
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
DEFAULT_ARTIFACTS = "artifacts/reconstruct-website"
TODO_MARKER = "<!-- rw:status=TODO -->"
DONE_MARKER = "<!-- rw:status=DONE -->"
MARKER_RE = re.compile(r"<!--\s*rw:status=(\w+)\s*-->")
MIN_BODY_CHARS = 200
HASH_LIMIT = 5 * 1024 * 1024
SKIP_DIRS = {".git", "node_modules", ".venv", "__pycache__", ".next", ".nuxt", ".svelte-kit",
             "dist", "build", ".turbo", ".cache", ".pytest_cache", "coverage"}
MAX_REENTRIES = 3

STATIC = frozenset({"static", "application", "production"})
APPLICATION = frozenset({"application", "production"})
INFRA = frozenset({"production"})
COVERAGE_STATUSES = {"pending", "complete", "unavailable", "waived", "not_applicable",
                     "stale", "contradictory"}
ARTIFACT_KINDS = {"screenshot", "measurement", "interaction_trace", "responsive_observation"}
ROUTE_STATUSES = {"observed", "excluded", "unavailable"}


# --------------------------------------------------------------------------- #
# The phase graph: names, order, profiles, artifacts, and required documents.
# Mirrors reconstruct_site's authoritative phase plan. The dynamic `page`
# phase repeats once per discovered route.
# --------------------------------------------------------------------------- #


@dataclasses.dataclass(frozen=True)
class Phase:
    name: str
    profiles: frozenset[str]
    artifacts: tuple[str, ...] = ()
    docs: tuple[str, ...] = ()
    shots: tuple[str, ...] = ()
    dynamic: bool = False
    max_turns: int = 30
    implementation: bool = False


_PHASES = (
    Phase("init", STATIC, ("initial_state", "research_scope"), ("initial-state.md", "constraints.md"), max_turns=10),
    Phase("recon", STATIC, ("route_inventory", "route_surface_inventory",
                            "viewport_environment_matrix", "visual_state_inventory"),
          ("route-inventory.md", "viewport-matrix.md", "visual-states.md"), max_turns=35),
    Phase("visual_research", STATIC, ("visual_spec", "visual_measurements", "screenshot"),
          ("visual-observations.md", "measurements.md"), ("screenshots",), max_turns=30),
    Phase("interaction_analysis", STATIC, ("interaction_inventory", "interaction_trace_catalog"),
          ("interaction-inventory.md", "interaction-traces.md"), max_turns=30),
    Phase("content_assets", STATIC, ("asset_inventory", "content_asset_inventory"),
          ("asset-inventory.md", "reuse-and-licensing.md"), max_turns=25),
    Phase("responsive_research", STATIC, ("responsive_research", "responsive_behavior_matrix"),
          ("responsive-observations.md", "breakpoints.md"), ("screenshots",), max_turns=30),
    Phase("architecture", STATIC, ("architecture",), ("architecture.md",), max_turns=25),
    Phase("design_system", STATIC, ("design_system",),
          ("design-system.md", "tokens.md", "component-map.md"), max_turns=25),
    Phase("research_gate", STATIC, ("fidelity_baseline", "research_coverage_report"),
          ("coverage-report.md", "fidelity-baseline.md"), max_turns=15),
    Phase("bootstrap", STATIC, ("bootstrap",), ("bootstrap-report.md",), max_turns=25, implementation=True),
    Phase("global_shell", STATIC, ("global_shell",), ("global-shell.md",), max_turns=30, implementation=True),
    Phase("component_system", STATIC, ("component_system",), ("component-system.md",), max_turns=30, implementation=True),
    Phase("page", STATIC, ("page",), ("pages.md",), max_turns=40, dynamic=True, implementation=True),
    Phase("data_layer", APPLICATION, ("data_layer",), ("data-layer.md",), max_turns=30, implementation=True),
    Phase("responsive_pass", STATIC, ("responsive",), ("responsive-pass.md",), max_turns=30, implementation=True),
    Phase("visual_validation", STATIC, ("visual_validation", "screenshot"),
          ("visual-validation.md",), ("screenshots",), max_turns=35, implementation=True),
    Phase("interaction_validation", STATIC, ("interaction_validation",),
          ("interaction-validation.md",), max_turns=35, implementation=True),
    Phase("accessibility", STATIC, ("accessibility",), ("accessibility.md",), max_turns=30, implementation=True),
    Phase("performance", STATIC, ("performance",), ("performance.md",), max_turns=30, implementation=True),
    Phase("fidelity_pass", STATIC, ("fidelity_pass",), ("fidelity-pass.md",), max_turns=30, implementation=True),
    Phase("sqlite_db", INFRA, ("sqlite_db",), ("sqlite-db.md",), max_turns=35, implementation=True),
    Phase("verify_sqlite", INFRA, ("verify_sqlite",), ("verify-sqlite.md",), max_turns=30, implementation=True),
    Phase("prisma", INFRA, ("prisma",), ("prisma.md",), max_turns=35, implementation=True),
    Phase("verify_prisma", INFRA, ("verify_prisma",), ("verify-prisma.md",), max_turns=30, implementation=True),
    Phase("tanstack_query", INFRA, ("tanstack_query",), ("tanstack-query.md",), max_turns=35, implementation=True),
    Phase("verify_tanstack", INFRA, ("verify_tanstack",), ("verify-tanstack.md",), max_turns=30, implementation=True),
    Phase("env_config", INFRA, ("env_config",), ("env-config.md",), max_turns=30, implementation=True),
    Phase("verify_env", INFRA, ("verify_env",), ("verify-env.md",), max_turns=30, implementation=True),
    Phase("docker", INFRA, ("docker",), ("docker.md",), max_turns=35, implementation=True),
    Phase("verify_docker", INFRA, ("verify_docker",), ("verify-docker.md",), max_turns=30, implementation=True),
    Phase("netlify", INFRA, ("netlify",), ("netlify.md",), max_turns=30, implementation=True),
    Phase("verify_netlify", INFRA, ("verify_netlify",), ("verify-netlify.md",), max_turns=30, implementation=True),
    Phase("caddy", INFRA, ("caddy",), ("caddy.md",), max_turns=30, implementation=True),
    Phase("verify_caddy", INFRA, ("verify_caddy",), ("verify-caddy.md",), max_turns=30, implementation=True),
    Phase("package_commands", INFRA, ("package_commands",), ("package-commands.md",), max_turns=30, implementation=True),
    Phase("verify_package", INFRA, ("verify_package",), ("verify-package.md",), max_turns=30, implementation=True),
    Phase("scripts", INFRA, ("scripts",), ("scripts.md",), max_turns=35, implementation=True),
    Phase("verify_scripts", INFRA, ("verify_scripts",), ("verify-scripts.md",), max_turns=30, implementation=True),
    Phase("docs", INFRA, ("docs",), ("docs.md",), max_turns=40, implementation=True),
    Phase("verify_docs", INFRA, ("verify_docs",), ("verify-docs.md",), max_turns=30, implementation=True),
    Phase("final_validation", STATIC, ("final_validation",),
          ("final-validation.md", "final-report.md"), ("screenshots",), max_turns=35, implementation=True),
)
PHASES = {p.name: p for p in _PHASES}
ORDER = tuple(p.name for p in _PHASES)

# Research phases whose docs feed the coverage matrix; a reopen of any of them
# stales the cells it produced.
RESEARCH_PHASES = ("recon", "visual_research", "interaction_analysis", "content_assets",
                   "responsive_research", "architecture", "design_system", "research_gate")
DELIVERABLE_PHASES = ("finding_report",)
DEFAULT_VIEWPORTS = (
    {"viewport_id": "mobile", "width": 390, "height": 844, "touch": True},
    {"viewport_id": "tablet", "width": 768, "height": 1024, "touch": True},
    {"viewport_id": "desktop", "width": 1440, "height": 900, "touch": False},
)

TEMPLATE_FOR = {
    "initial-state.md": "initial-state.md",
    "route-inventory.md": "route-inventory.md",
    "visual-observations.md": "visual-observations.md",
    "interaction-inventory.md": "interaction-inventory.md",
    "asset-inventory.md": "asset-inventory.md",
    "responsive-observations.md": "responsive-observations.md",
    "architecture.md": "architecture.md",
    "design-system.md": "design-system.md",
    "coverage-report.md": "research-gate.md",
    "pages.md": "page-log.md",
    "final-report.md": "final-report.md",
}

PURPOSE = {
    "initial-state.md": "Reference URL, target directory, constraints, route scope, policies.",
    "constraints.md": "Stack, conventions, exclusions, legal limits, accepted fidelity exceptions.",
    "route-inventory.md": "Every route/surface: purpose, layout, components, interactions, data.",
    "viewport-matrix.md": "Viewports and environments used for research, and why.",
    "visual-states.md": "Per route: loaded, empty, error, loading, modal and other visual states.",
    "visual-observations.md": "Measured typography, spacing, colour, borders, shadows, layout.",
    "measurements.md": "Concrete numbers per element, with tolerance and source.",
    "interaction-inventory.md": "Each interaction: trigger, behaviour, state change, data.",
    "interaction-traces.md": "Action sequences with observable outcomes and URL/data effects.",
    "asset-inventory.md": "Logos, icons, images, fonts, video; real dimensions and formats.",
    "reuse-and-licensing.md": "What may be reused, what must be recreated, and on what basis.",
    "responsive-observations.md": "Per route and viewport: reflow, visibility, overflow, targets.",
    "breakpoints.md": "Observed breakpoint intervals and the behaviour that changes at each.",
    "architecture.md": "Target route structure, server/client boundaries, components, data flow.",
    "design-system.md": "Tokens and component patterns derived from the reference evidence.",
    "tokens.md": "Type scale, spacing, colour, radius, shadow, breakpoints as concrete values.",
    "component-map.md": "Reference element to reusable component mapping.",
    "coverage-report.md": "Coverage counts, blockers, exceptions; links to the baseline hash.",
    "fidelity-baseline.md": "The approved baseline: routes, viewports, evidence IDs, tolerances.",
    "bootstrap-report.md": "How the project was created and how health was verified.",
    "global-shell.md": "Root layout, header, navigation, footer, theme work.",
    "component-system.md": "Reusable component library built over the primitives.",
    "pages.md": "Per-route implementation log; one section per implemented route.",
    "data-layer.md": "Data access, caching, loading/error states, mock boundaries.",
    "responsive-pass.md": "Implemented responsive behaviour per breakpoint.",
    "visual-validation.md": "Implementation screenshots compared to the reference.",
    "interaction-validation.md": "Major user flows tested against reference behaviour.",
    "accessibility.md": "Semantic, keyboard, focus, label, contrast and dialog checks.",
    "performance.md": "Client bundles, images, caching, rendering and layout stability.",
    "fidelity-pass.md": "Fine-grained polish: 2-4px spacing, weights, radii, states.",
    "final-validation.md": "Every gate, command, route and limitation at completion time.",
    "final-report.md": "What was built, what was verified, what remains.",
    "sqlite-db.md": "SQLite schema, deterministic seed, reset/reseed workflow.",
    "verify-sqlite.md": "Seed reproducibility and application consumption verified.",
    "prisma.md": "Prisma schema, migrations, client generation and seed.",
    "verify-prisma.md": "Fresh and existing migrations, generation, relations and types verified.",
    "tanstack-query.md": "QueryClient, query keys, mutations, cache invalidation.",
    "verify-tanstack.md": "Query states, client/server boundaries, server-only code excluded.",
    "env-config.md": "Environment files with every variable documented.",
    "verify-env.md": "Every variable documented, no secrets, names match code.",
    "docker.md": "Dockerfile, compose, ignore files and container docs.",
    "verify-docker.md": "Container build, startup, health and secret hygiene verified.",
    "netlify.md": "Build command, publish directory, redirects and headers.",
    "verify-netlify.md": "Hosting configuration and build compatibility verified.",
    "caddy.md": "Reverse proxy, HTTPS, headers and compression.",
    "verify-caddy.md": "Proxy syntax, upstream, ports and WebSocket behaviour verified.",
    "package-commands.md": "Development, quality, database, container and deploy commands.",
    "verify-package.md": "Each documented command exists and runs.",
    "scripts.md": "Automation scripts and their safety properties.",
    "verify-scripts.md": "Script syntax, permissions, prerequisites and safeguards verified.",
    "docs.md": "Operator and developer documentation.",
    "verify-docs.md": "Docs audited against the real files, commands and paths.",
}

VIEWPORT_HINT = ["320x568", "375x812", "390x844", "768x1024", "1024x768", "1440x900"]


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #


class Refused(Exception):
    """The request breaks a workflow rule (exit status 2)."""


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def read_clean(path: Path) -> str:
    return re.sub(r"<!--.*?-->", "", read(path), flags=re.S)


def body_text(raw: str) -> str:
    no_comments = re.sub(r"<!--.*?-->", "", raw, flags=re.S)
    lines = [ln for ln in no_comments.splitlines() if ln.strip() and not ln.lstrip().startswith("#")]
    return "\n".join(lines)


def norm(text: str) -> str:
    text = text.lower().replace("×", "x").replace("✕", "x")
    return re.sub(r"(\d+)\s*x\s*(\d+)", r"\1x\2", text)


def sha256_file(path: Path) -> str:
    st = path.stat()
    if st.st_size > HASH_LIMIT:
        return f"size:{st.st_size}:{st.st_mtime_ns}"
    return hashlib.sha256(path.read_bytes()).hexdigest()


def cell_id(route: str, viewport: str, state: str, interaction: str) -> str:
    return "|".join((route, viewport, state, interaction, "reference"))


def split_cell(value: str) -> tuple[str, str, str, str, str]:
    parts = value.split("|")
    if len(parts) != 5:
        raise ValueError(f"malformed cell id {value!r}")
    return tuple(parts)  # type: ignore[return-value]


def table_rows(text: str) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    header: list[str] | None = None
    for line in text.splitlines():
        if not line.strip().startswith("|"):
            header = None
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if all(re.fullmatch(r":?-{2,}:?", c) for c in cells if c):
            continue
        if header is None:
            header = [c.lower() for c in cells]
            continue
        rows.append(dict(zip(header, cells, strict=False)))
    return rows


def phase_dir_name(name: str) -> str:
    return f"{ORDER.index(name) + 1:02d}-{name.replace('_', '-')}"


def required_kinds(profile: str) -> tuple[str, ...]:
    """Evidence kinds the research gate demands per cell for this profile."""
    if profile == "static":
        return ("screenshot", "measurement", "responsive_observation")
    return ("screenshot", "measurement", "responsive_observation", "interaction_trace")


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
            raise Refused(f"no run at {self.dir}; start with `rw.py init`")
        return json.loads(read(self.state_path))

    def save(self, state: dict) -> None:
        self.state_path.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n")

    def phase_dir(self, name: str) -> Path:
        return self.dir / phase_dir_name(name)

    def evidence_path(self, rel: str) -> Path:
        path = Path(rel)
        return path if path.is_absolute() else self.root / path


# --------------------------------------------------------------------------- #
# Snapshot / guard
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


def take_snapshot(run: Run) -> dict[str, str]:
    return {n: sha256_file(run.root / n) for n in tracked_files(run.root, run.rel)}


def guard(run: Run, state: dict) -> list[str]:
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
# The plan and the coverage matrix
# --------------------------------------------------------------------------- #


def active_plan(state: dict) -> tuple[str, ...]:
    profile = state["profile"]
    if profile == "custom":
        return tuple(state["custom_phases"])
    return tuple(name for name in ORDER if profile in PHASES[name].profiles)


def viewports(state: dict) -> list[dict]:
    return list(state.get("viewports") or DEFAULT_VIEWPORTS)


def route_specs(state: dict) -> list[dict]:
    return list(state.get("routes", []))


def matrix_cells(state: dict) -> dict[str, dict]:
    """Expand routes x viewports x states x interactions into obligation cells."""
    cells: dict[str, dict] = {}
    for route in route_specs(state):
        states = route.get("states") or ["loaded"]
        clusters = route.get("interactions") or ["page"]
        for vp in viewports(state):
            for visual_state in states:
                for cluster in clusters:
                    cid = cell_id(route["route"], vp["viewport_id"], visual_state, cluster)
                    base_status = "pending"
                    if route.get("status") == "excluded":
                        base_status = "not_applicable"
                    elif route.get("status") == "unavailable":
                        base_status = "unavailable"
                    cells[cid] = {
                        "cell_id": cid,
                        "route": route["route"],
                        "viewport": vp["viewport_id"],
                        "state": visual_state,
                        "interaction": cluster,
                        "status": base_status,
                        "required_artifacts": list(required_kinds(state["profile"])),
                        "artifact_ids": [],
                        "limitations": [route["reason"]] if route.get("reason") else [],
                        "receipt": "",
                        "phase": "",
                        "observed_at": 0.0,
                    }
    # Observations recorded by the agent override the derived defaults.
    for cid, stored in state.get("cells", {}).items():
        if cid not in cells:
            continue
        merged = dict(cells[cid])
        merged.update({k: stored[k] for k in stored if k != "cell_id"})
        cells[cid] = merged
    return cells


def blocking_cells(cells: dict[str, dict]) -> list[str]:
    allowed = {"complete", "waived", "not_applicable"}
    return sorted(cid for cid, cell in cells.items() if cell["status"] not in allowed)


def artifact_kinds(cell: dict) -> set[str]:
    return {item.split(":", 1)[0] for item in cell.get("artifact_ids", []) if ":" in item}


def cell_is_complete(cell: dict) -> bool:
    return set(cell["required_artifacts"]) <= artifact_kinds(cell)


def coverage_digest(state: dict) -> dict:
    cells = matrix_cells(state)
    counts = {key: 0 for key in sorted(COVERAGE_STATUSES)}
    for cell in cells.values():
        counts[cell["status"]] = counts.get(cell["status"], 0) + 1
    blocking = blocking_cells(cells)
    return {
        "routes": len(route_specs(state)),
        "viewports": [vp["viewport_id"] for vp in viewports(state)],
        "cells": len(cells),
        "counts": counts,
        "blocking_cell_ids": blocking[:50],
        "blocking_truncated": len(blocking) > 50,
    }


def baseline_hash(state: dict) -> str:
    """Deterministic hash of the approved baseline inputs (no volatile fields)."""
    payload = {
        "profile": state["profile"],
        "reference_url": state.get("reference_url", ""),
        "target_directory": state.get("target_directory", ""),
        "routes": [
            {k: r.get(k) for k in ("route", "purpose", "states", "interactions", "status")}
            for r in route_specs(state)
        ],
        "viewports": viewports(state),
        "cells": [
            {
                "cell_id": c["cell_id"],
                "status": c["status"],
                "artifact_ids": sorted(c["artifact_ids"]),
            }
            for c in sorted(matrix_cells(state).values(), key=lambda c: c["cell_id"])
        ],
    }
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


# --------------------------------------------------------------------------- #
# Gate checks
# --------------------------------------------------------------------------- #


def check_docs(run: Run, phase: Phase) -> list[str]:
    base = run.phase_dir(phase.name)
    problems: list[str] = []
    for name in phase.docs:
        path = base / name
        if not path.is_file():
            problems.append(f"missing {path.relative_to(run.root)}")
            continue
        raw = read(path)
        marker = MARKER_RE.search(raw)
        if marker is None or marker.group(1).upper() != "DONE":
            problems.append(f"{path.relative_to(run.root)}: status marker is not `{DONE_MARKER}` "
                            "(still a stub, or the marker was deleted)")
        elif len(body_text(raw)) < MIN_BODY_CHARS:
            problems.append(f"{path.relative_to(run.root)}: under {MIN_BODY_CHARS} characters of "
                            "real content; write it up or state the limitation in full")
    for sub in phase.shots:
        d = base / sub
        waived = (d / "limitations.md").is_file() and len(body_text(read(d / "limitations.md"))) >= 40
        has_file = d.is_dir() and any(
            p.is_file() and p.name not in {".gitkeep", "limitations.md"} for p in d.rglob("*")
        )
        if not (has_file or waived):
            problems.append(f"{d.relative_to(run.root)}: no screenshots; add them, or write "
                            "limitations.md in that directory saying why none could be captured")
    return problems


def check_viewports(run: Run, state: dict, phase: str) -> list[str]:
    base = run.phase_dir(phase)
    waiver = base / "limitations.md"
    if waiver.is_file() and len(body_text(read(waiver))) >= 40:
        return []
    text = "\n".join(read_clean(base / name) for name in PHASES[phase].docs if (base / name).is_file())
    low = norm(text)
    missing = [vp["viewport_id"] for vp in viewports(state)
               if vp["viewport_id"].lower() not in low
               and f"{vp['width']}x{vp['height']}" not in low]
    return [f"{phase_dir_name(phase)}: viewport(s) never mentioned: {', '.join(missing)} "
            "(cover them, or document why not in limitations.md)"] if missing else []


def check_routes_documented(run: Run, state: dict, phase: str, doc: str) -> list[str]:
    path = run.phase_dir(phase) / doc
    if not path.is_file():
        return []
    text = read_clean(path)
    missing = [r["route"] for r in route_specs(state) if r["route"] not in text]
    return [f"{doc} omits route(s): {', '.join(missing)}"] if missing else []


def check_evidence(run: Run, state: dict) -> list[str]:
    problems = []
    for cid, cell in matrix_cells(state).items():
        for artifact in cell.get("artifacts", []):
            path = run.evidence_path(artifact["path"])
            if not path.is_file():
                problems.append(f"evidence for {cid} is missing: {artifact['path']}")
            elif artifact.get("sha256") and sha256_file(path) != artifact["sha256"]:
                problems.append(f"evidence changed since it was recorded: {artifact['path']}")
    return problems


def gate_init(run: Run, state: dict) -> list[str]:
    problems = check_docs(run, PHASES["init"])
    scope = run.phase_dir("init") / "initial-state.md"
    if scope.is_file():
        text = read_clean(scope)
        checks = [(state.get("reference_url", ""), "reference URL")]
        target = state.get("target_directory", "")
        # "." and "" carry no information; only assert a real, specific directory.
        if target.strip() not in {"", ".", "./"}:
            checks.append((target, "target directory"))
        for value, label in checks:
            if value and value not in text:
                problems.append(f"initial-state.md does not state the {label} {value!r}")
    return problems


def gate_recon(run: Run, state: dict) -> list[str]:
    problems = check_docs(run, PHASES["recon"])
    problems += check_viewports(run, state, "recon")
    problems += check_routes_documented(run, state, "recon", "route-inventory.md")
    if not route_specs(state):
        problems.append("no routes registered; use `rw.py route /path ...` so coverage can be built")
    return problems


def gate_research_phase(run: Run, state: dict, phase: str) -> list[str]:
    problems = check_docs(run, PHASES[phase])
    if phase == "responsive_research":
        problems += check_viewports(run, state, phase)
    if phase == "visual_research":
        problems += check_routes_documented(run, state, phase, "visual-observations.md")
    if phase == "interaction_analysis":
        problems += check_routes_documented(run, state, phase, "interaction-inventory.md")
    return problems


def gate_research_gate(run: Run, state: dict) -> list[str]:
    problems = check_docs(run, PHASES["research_gate"])
    problems += check_evidence(run, state)
    cells = matrix_cells(state)
    if not cells:
        return problems + ["no coverage cells; register routes before the research gate"]
    blocking = blocking_cells(cells)
    if blocking:
        problems.append(f"{len(blocking)} blocking coverage cell(s); e.g. {', '.join(blocking[:5])}")
    for cid, cell in cells.items():
        if cell["status"] == "complete" and not cell_is_complete(cell):
            missing = sorted(set(cell["required_artifacts"]) - artifact_kinds(cell))
            problems.append(f"{cid}: complete but missing {', '.join(missing)} evidence")
        if cell["status"] == "unavailable" and not cell.get("limitations"):
            problems.append(f"{cid}: unavailable without a recorded limitation/reason")
    decision = state.get("approval") or {}
    if not decision.get("approved"):
        problems.append("research baseline is not approved; run `rw.py approve`")
    elif decision.get("baseline_hash") != baseline_hash(state):
        problems.append("the approved baseline is stale: research changed since approval. "
                        "Re-run `rw.py approve`")
    report = run.phase_dir("research_gate") / "coverage-report.md"
    if report.is_file() and decision.get("baseline_hash"):
        if decision["baseline_hash"] not in read_clean(report):
            problems.append("coverage-report.md must record the approved baseline hash "
                            f"{decision['baseline_hash']}")
    return problems


def gate_page(run: Run, state: dict) -> list[str]:
    problems = check_docs(run, PHASES["page"])
    log = run.phase_dir("page") / "pages.md"
    if log.is_file():
        text = read_clean(log)
        missing = [r["route"] for r in route_specs(state) if r["route"] not in text]
        if missing:
            problems.append(f"pages.md has no section for route(s): {', '.join(missing)}")
        if "**Status:** implemented" not in text:
            problems.append("pages.md has no route marked `**Status:** implemented`")
    return problems


def gate_visual_validation(run: Run, state: dict) -> list[str]:
    problems = check_docs(run, PHASES["visual_validation"])
    problems += check_routes_documented(run, state, "visual_validation", "visual-validation.md")
    base = run.phase_dir("visual_validation")
    if not (base / "limitations.md").is_file():
        text = read_clean(base / "visual-validation.md") if (base / "visual-validation.md").is_file() else ""
        if not re.search(r"(?i)screenshot", text):
            problems.append("visual-validation.md cites no screenshot comparison")
    return problems


def gate_final_validation(run: Run, state: dict) -> list[str]:
    problems = check_docs(run, PHASES["final_validation"])
    verdict = state.get("verdict") or {}
    if not verdict.get("status"):
        problems.append("no final verdict recorded; run `rw.py verdict complete|blocked`")
    elif verdict["status"] == "complete" and not verdict.get("summary"):
        problems.append("a complete verdict needs a summary of the checks that passed")
    elif verdict["status"] == "blocked" and len(str(verdict.get("issue", ""))) < 20:
        problems.append("a blocked verdict needs a concrete issue")
    report = run.phase_dir("final_validation") / "final-report.md"
    if report.is_file() and verdict.get("summary"):
        if verdict["status"] == "blocked" and str(verdict.get("issue", "")) not in read_clean(report):
            problems.append("final-report.md must record the blocking issue")
    return problems


GATE_CHECKS = {
    "init": gate_init,
    "recon": gate_recon,
    "visual_research": lambda r, s: gate_research_phase(r, s, "visual_research"),
    "interaction_analysis": lambda r, s: gate_research_phase(r, s, "interaction_analysis"),
    "content_assets": lambda r, s: gate_research_phase(r, s, "content_assets"),
    "responsive_research": lambda r, s: gate_research_phase(r, s, "responsive_research"),
    "architecture": lambda r, s: gate_research_phase(r, s, "architecture"),
    "design_system": lambda r, s: gate_research_phase(r, s, "design_system"),
    "research_gate": gate_research_gate,
    "page": gate_page,
    "visual_validation": gate_visual_validation,
    "final_validation": gate_final_validation,
}


def run_gate(run: Run, state: dict, name: str) -> list[str]:
    check = GATE_CHECKS.get(name, lambda r, s: check_docs(r, PHASES[name]))
    problems = check(run, state)
    if not PHASES[name].implementation:
        problems += [f"[guard] {c}" for c in guard(run, state)]
    return problems


# --------------------------------------------------------------------------- #
# Commands
# --------------------------------------------------------------------------- #


def stub(name: str) -> str:
    tpl = TEMPLATES / TEMPLATE_FOR[name] if name in TEMPLATE_FOR else None
    if tpl and tpl.is_file():
        body = read(tpl)
    else:
        title = name[:-3].replace("-", " ").capitalize()
        body = f"# {title}\n\n<!-- Purpose: {PURPOSE.get(name, title)} -->\n"
    return f"{TODO_MARKER}\n<!-- Replace TODO with DONE only when this file is complete. -->\n{body}"


def cmd_init(run: Run, args: argparse.Namespace) -> int:
    if run.exists() and not args.force:
        raise Refused(f"{run.dir} already holds a run; resume it with `rw.py status` "
                      "(or pass --force to overwrite the scaffolding, never your findings)")
    profile = args.profile
    custom = tuple(p.strip().replace("-", "_") for p in (args.phases or "").split(",") if p.strip())
    if profile == "custom":
        if not custom:
            raise Refused("custom profile requires --phases (comma-separated phase names)")
        unknown = [p for p in custom if p not in PHASES]
        if unknown:
            raise Refused(f"unknown phase(s): {', '.join(unknown)}")
        if custom[0] != "init" or custom[-1] != "final_validation":
            raise Refused("custom profile must start with init and end with final_validation")
        if "research_gate" not in custom:
            raise Refused("custom profile must include research_gate before implementation")
        canonical = tuple(p for p in ORDER if p in set(custom))
        if custom != canonical:
            raise Refused("custom phases must follow the authoritative plan order")
        if len(set(custom)) != len(custom):
            raise Refused("custom profile contains duplicate phases")
        if any(name not in PHASES["research_gate"].profiles for name in custom):
            raise Refused("custom phases must be available to a normal profile")
    vps = []
    for raw in args.viewport or []:
        m = re.fullmatch(r"([A-Za-z0-9_-]+):(\d+)x(\d+)(?::touch)?", raw)
        if not m:
            raise Refused(f"viewport must look like mobile:390x844 or tablet:768x1024:touch, got {raw!r}")
        vps.append({"viewport_id": m.group(1), "width": int(m.group(2)),
                    "height": int(m.group(3)), "touch": raw.endswith(":touch")})
    if len({v["viewport_id"] for v in vps}) != len(vps):
        raise Refused("viewport IDs must be unique")
    run.dir.mkdir(parents=True, exist_ok=True)
    plan = custom if profile == "custom" else tuple(
        name for name in ORDER if profile in PHASES[name].profiles
    )
    created = 0
    for index, name in enumerate(plan):
        base = run.dir / f"{ORDER.index(name) + 1:02d}-{name.replace('_', '-')}"
        base.mkdir(parents=True, exist_ok=True)
        for doc in PHASES[name].docs:
            path = base / doc
            if not path.exists():
                path.write_text(stub(doc))
                created += 1
        for sub in PHASES[name].shots:
            (base / sub).mkdir(parents=True, exist_ok=True)
            keep = base / sub / ".gitkeep"
            if not keep.exists():
                keep.write_text("")
    state = {
        "version": 1,
        "profile": profile,
        "custom_phases": list(custom),
        "reference_url": args.url or "",
        "target_directory": args.target or "",
        "scope": args.scope or "entire reference site",
        "created": now(),
        "viewports": vps or [dict(v) for v in DEFAULT_VIEWPORTS],
        "routes": [],
        "cells": {},
        "approval": {},
        "gates": {},
        "reopenings": [],
        "reentries_used": 0,
        "max_reentries": args.max_reentries,
        "implementation_started": None,
        "verdict": {},
        "allowed": [],
    }
    run.state_path.parent.mkdir(parents=True, exist_ok=True)
    run.save(state)
    run.snapshot_path.write_text(json.dumps(take_snapshot(run), indent=0, sort_keys=True))
    print(f"initialised {run.rel}/  profile={profile}  phases={len(plan)}  "
          f"viewports={', '.join(v['viewport_id'] for v in state['viewports'])}")
    print(f"created {created} stub files; baseline snapshot of the application written")
    print("next: Phase 1 init. Fill the stubs, then `rw.py gate init`.")
    return 0


def cmd_status(run: Run, _args: argparse.Namespace) -> int:
    state = run.load()
    plan = active_plan(state)
    digest = coverage_digest(state)
    print(f"scope: {state['scope']}    profile: {state['profile']}    mode: "
          f"{'IMPLEMENTATION' if state['implementation_started'] else 'research (locked)'}")
    print(f"coverage: {digest['cells']} cell(s) over {digest['routes']} route(s); "
          f"blocking={len(blocking_cells(matrix_cells(state)))}")
    for name in plan:
        gate = state["gates"].get(name)
        mark = f"PASS {gate['at']}" if gate else "open"
        print(f"  {phase_dir_name(name):<24} {mark}")
    nxt = next_phase(state)
    if nxt is None:
        print("all phases passed.")
    elif nxt == "bootstrap" and not state["implementation_started"]:
        print("next: `rw.py begin-implementation`, then bootstrap.")
    else:
        print(f"next: {nxt} -> `rw.py gate {nxt}`")
    return 0


def next_phase(state: dict) -> str | None:
    for name in active_plan(state):
        if name not in state["gates"]:
            return name
    return None


def cmd_route(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    route = args.path.split("?")[0].split("#")[0].strip() or "/"
    status = args.status
    if status not in ROUTE_STATUSES:
        raise Refused(f"route status must be one of {', '.join(sorted(ROUTE_STATUSES))}")
    if status in {"excluded", "unavailable"} and len(args.reason.strip()) < 10:
        raise Refused("excluded/unavailable routes need a real --reason")
    states = [s.strip() for s in (args.states or "loaded").split(",") if s.strip()]
    interactions = [s.strip() for s in (args.interactions or "page").split(",") if s.strip()]
    for item in (*states, *interactions):
        if not re.fullmatch(r"[^\x00-\x1f\x7f]{1,128}", item):
            raise Refused(f"invalid state/interaction name {item!r}")
    entry = {
        "route": route,
        "purpose": args.purpose or "",
        "states": states,
        "interactions": interactions,
        "status": status,
        "reason": args.reason or "",
    }
    existing = next((r for r in state["routes"] if r["route"] == route), None)
    if existing is not None:
        existing.update(entry)
    else:
        state["routes"].append(entry)
    run.save(state)
    print(f"route {route}: states={','.join(states)} interactions={','.join(interactions)} "
          f"status={status}")
    return 0


def resolve_cells(state: dict, args: argparse.Namespace) -> list[str]:
    cells = matrix_cells(state)
    explicit = [c.strip() for c in (getattr(args, "cells", "") or "").split(",") if c.strip()]
    if explicit:
        unknown = [c for c in explicit if c not in cells]
        if unknown:
            raise Refused(f"unknown coverage cell(s): {', '.join(unknown)}")
        return explicit
    route = args.route or "/"
    vp = args.viewport
    state_name = args.state or "loaded"
    interaction = args.interaction
    matched = []
    for cid, cell in cells.items():
        if cell["route"] != route:
            continue
        if vp and cell["viewport"] != vp:
            continue
        if cell["state"] != state_name:
            continue
        if interaction and interaction != "all" and cell["interaction"] != interaction:
            continue
        matched.append(cid)
    if not matched:
        raise Refused(f"no coverage cell matches route={route!r} viewport={vp!r} "
                      f"state={state_name!r} interaction={interaction!r}")
    return sorted(matched)


def cmd_observe(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    if args.kind not in ARTIFACT_KINDS:
        raise Refused(f"kind must be one of {', '.join(sorted(ARTIFACT_KINDS))}")
    if args.status not in {"complete", "unavailable", "waived", "not_applicable"}:
        raise Refused("observation status must be complete, unavailable, waived or not_applicable")
    targets = resolve_cells(state, args)
    artifacts = []
    if args.artifact:
        path = run.evidence_path(args.artifact)
        if not path.is_file():
            raise Refused(f"artifact does not exist: {args.artifact}")
        artifacts.append({"kind": args.kind, "path": args.artifact,
                          "sha256": sha256_file(path)})
    if args.status == "complete" and not artifacts:
        raise Refused("a complete observation needs at least one --artifact")
    if args.status in {"unavailable", "waived", "not_applicable"} and len(args.reason.strip()) < 10:
        raise Refused(f"{args.status} observations need a real --reason")
    phase = args.phase or ""
    if phase and phase not in PHASES:
        raise Refused(f"unknown phase {phase!r}")
    stored = state.setdefault("cells", {})
    for cid in targets:
        cell = dict(stored.get(cid, {}))
        cell["cell_id"] = cid
        cell.setdefault("artifact_ids", [])
        cell.setdefault("artifacts", [])
        cell.setdefault("limitations", [])
        if artifacts:
            for artifact in artifacts:
                artifact_id = f"{artifact['kind']}:{artifact['sha256'][:16]}"
                if artifact_id not in cell["artifact_ids"]:
                    cell["artifact_ids"].append(artifact_id)
                    cell["artifacts"].append(artifact)
            cell["status"] = "complete" if cell_is_complete({**cell,
                                                             "required_artifacts": list(required_kinds(state["profile"]))}) else "pending"
        else:
            cell["status"] = args.status
            if args.reason:
                cell["limitations"] = sorted(set(cell["limitations"]) | {args.reason.strip()})
        cell["receipt"] = f"{phase or 'agent'}:{cid}"
        cell["phase"] = phase
        cell["observed_at"] = dt.datetime.now(dt.timezone.utc).timestamp()
        stored[cid] = cell
    run.save(state)
    print(f"recorded {len(targets)} cell(s) via {args.kind}"
          + (f" status={args.status}" if not artifacts else ""))
    return 0


def cmd_matrix(run: Run, _args: argparse.Namespace) -> int:
    state = run.load()
    digest = coverage_digest(state)
    print(json.dumps(digest, indent=2, sort_keys=True))
    return 0


def cmd_approve(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    cells = matrix_cells(state)
    if not cells:
        print("refused: no coverage cells; register routes before approving", file=sys.stderr)
        return 1
    # Independent of the approval record itself: evidence and completeness.
    problems = check_evidence(run, state)
    for cid, cell in cells.items():
        if cell["status"] == "complete" and not cell_is_complete(cell):
            missing = sorted(set(cell["required_artifacts"]) - artifact_kinds(cell))
            problems.append(f"{cid}: complete but missing {', '.join(missing)} evidence")
        if cell["status"] == "unavailable" and not cell.get("limitations"):
            problems.append(f"{cid}: unavailable without a recorded limitation/reason")
    if problems:
        print(f"research approval FAILED ({len(problems)} problem(s)):", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    degraded = [c.strip() for c in (args.degraded or "").split(",") if c.strip()]
    unavailable = sorted(cid for cid, c in cells.items() if c["status"] == "unavailable")
    if degraded:
        unknown = sorted(set(degraded) - set(unavailable))
        missing = sorted(set(unavailable) - set(degraded))
        if unknown:
            print(f"refused: unknown or non-unavailable exception(s): {', '.join(unknown)}",
                  file=sys.stderr)
            return 1
        if missing:
            print(f"refused: unlisted unavailable cell(s): {', '.join(missing)}", file=sys.stderr)
            return 1
        if len(args.rationale.strip()) < 20:
            print("refused: degraded approval needs a rationale of at least 20 characters",
                  file=sys.stderr)
            return 1
        status = "approved_degraded"
    else:
        if unavailable:
            print("refused: unavailable cells remain; list every one with "
                  "`rw.py approve --degraded IDS --rationale TEXT`", file=sys.stderr)
            return 1
        non_degraded = [cid for cid in blocking_cells(cells)
                        if cells[cid]["status"] != "unavailable"]
        if non_degraded:
            print(f"refused: {len(non_degraded)} blocking cell(s) are not unavailable and cannot "
                  f"be approved: {', '.join(non_degraded[:10])}", file=sys.stderr)
            return 1
        if len(args.summary.strip()) < 20:
            print("refused: approval needs a summary of at least 20 characters", file=sys.stderr)
            return 1
        status = "approved"
    state["approval"] = {
        "status": status,
        "approved": True,
        "summary": args.summary.strip(),
        "rationale": args.rationale.strip(),
        "exception_ids": degraded,
        "baseline_hash": baseline_hash(state),
        "approved_at": now(),
    }
    run.save(state)
    print(f"research baseline {status}; hash={state['approval']['baseline_hash']}")
    print("record this hash in coverage-report.md and fidelity-baseline.md, then "
          "`rw.py gate research_gate`.")
    return 0


def cmd_gate(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    name = args.phase.strip().lower().replace("-", "_")
    if name not in PHASES:
        raise Refused(f"unknown phase {args.phase!r}")
    plan = active_plan(state)
    if name not in plan:
        raise Refused(f"phase {name!r} is not part of the {state['profile']!r} plan "
                      f"({len(plan)} phases)")
    position = plan.index(name)
    for earlier in plan[:position]:
        if earlier not in state["gates"]:
            raise Refused(f"phase {earlier!r} has not passed; phases run in plan order")
    if PHASES[name].implementation and not state["implementation_started"]:
        raise Refused("implementation is locked; run `rw.py begin-implementation` first")
    problems = run_gate(run, state, name)
    if problems:
        print(f"PHASE {name} FAILED ({len(problems)} problem{'s' * (len(problems) != 1)}):",
              file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    state["gates"][name] = {"at": now()}
    if name == "final_validation":
        verdict = state.get("verdict") or {}
        state["outcome"] = "complete" if verdict.get("status") == "complete" else (
            "blocked" if verdict.get("status") == "blocked" else "failed")
    run.save(state)
    print(f"PHASE {name} PASSED")
    nxt = next_phase(state)
    if nxt is None:
        print("all phases passed.")
    elif nxt == "bootstrap" and not state["implementation_started"]:
        print("research gate passed. next: `rw.py begin-implementation`.")
    return 0


def cmd_begin(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    if state["implementation_started"] and not args.force:
        raise Refused("implementation has already started")
    plan = list(active_plan(state))
    gate_pos = plan.index("research_gate")
    for name in plan[: gate_pos + 1]:
        if name not in state["gates"]:
            raise Refused(f"phase {name!r} has not passed; the research gate and everything "
                          "before it must be complete before implementation")
    if "research_gate" not in state["gates"]:
        raise Refused("the research gate has not passed; implementation stays locked")
    stale = [f"{name}: {p}" for name in plan[: gate_pos + 1]
             for p in run_gate(run, state, name)]
    if stale:
        print("an earlier phase no longer passes (artefacts edited or reverted):", file=sys.stderr)
        for item in stale:
            print(f"  - {item}", file=sys.stderr)
        return 1
    changed = guard(run, state)
    if changed:
        print("application files changed during research:", file=sys.stderr)
        for c in changed:
            print(f"  {c}", file=sys.stderr)
        print("revert them, or record a legitimate tooling side effect with "
              "`rw.py allow GLOB REASON`.", file=sys.stderr)
        return 1
    state["implementation_started"] = now()
    run.save(state)
    print("implementation UNLOCKED. Implement in plan order; `rw.py gate <phase>` after each.")
    return 0


def cmd_reopen(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    target = args.phase.strip().lower().replace("-", "_")
    plan = active_plan(state)
    if target not in plan:
        raise Refused(f"phase {target!r} is not in the active plan")
    if len(args.reason.strip()) < 20:
        raise Refused("re-entry needs a real reason (at least 20 characters)")
    used = state.get("reentries_used", 0)
    if used >= state.get("max_reentries", MAX_REENTRIES):
        raise Refused(f"re-entry budget exhausted ({used}/{state.get('max_reentries', MAX_REENTRIES)})")
    target_pos = ORDER.index(target)
    affected = []
    # Artefacts/phases at or after the target are invalidated.
    for name in plan:
        if ORDER.index(name) >= target_pos and name in state["gates"]:
            del state["gates"][name]
            affected.append(name)
    # Stale any coverage cell observed by the re-entered research phase or later.
    for cid, cell in state.get("cells", {}).items():
        phase = cell.get("phase", "")
        if phase and phase in PHASES and ORDER.index(phase) >= target_pos:
            cell["status"] = "stale"
            cell["limitations"] = sorted(set(cell.get("limitations", [])) |
                                         {f"stale after re-entry to {target}: {args.reason.strip()}"})
    if target_pos <= ORDER.index("research_gate"):
        state["approval"] = {}
    state["reentries_used"] = used + 1
    state["reopenings"].append({
        "target_phase": target,
        "reason": args.reason.strip(),
        "invalidated_phases": affected,
        "at": now(),
    })
    run.save(state)
    print(f"re-entry to {target} recorded ({used + 1}/{state.get('max_reentries', MAX_REENTRIES)}).")
    print(f"invalidated {len(affected)} phase gate(s); redo {target} and everything after it.")
    return 0


def cmd_verdict(run: Run, args: argparse.Namespace) -> int:
    state = run.load()
    if args.status == "complete":
        if len(args.summary.strip()) < 20:
            raise Refused("a complete verdict needs a real summary of the checks that passed")
        state["verdict"] = {"status": "complete", "summary": args.summary.strip(), "at": now()}
    else:
        if len(args.issue.strip()) < 20:
            raise Refused("a blocked verdict needs a concrete issue")
        state["verdict"] = {"status": "blocked", "issue": args.issue.strip(), "at": now()}
    run.save(state)
    print(f"final verdict recorded: {args.status}")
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
              "`rw.py allow GLOB REASON`.", file=sys.stderr)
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


def cmd_evidence(run: Run, _args: argparse.Namespace) -> int:
    state = run.load()
    problems = check_evidence(run, state)
    if problems:
        print(f"evidence verification FAILED ({len(problems)} problem(s)):", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    print(f"evidence ok: {len(state.get('cells', {}))} recorded cell(s) verified")
    return 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--root", default=".", help="target repository root (default: cwd)")
    ap.add_argument("--artifacts", default=DEFAULT_ARTIFACTS,
                    help=f"artefact directory relative to root (default: {DEFAULT_ARTIFACTS})")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("init")
    p.add_argument("--url", default="")
    p.add_argument("--target", default="")
    p.add_argument("--profile", default="application",
                   choices=("static", "application", "production", "custom"))
    p.add_argument("--phases", default="")
    p.add_argument("--scope", default="")
    p.add_argument("--viewport", action="append", default=[])
    p.add_argument("--max-reentries", type=int, default=MAX_REENTRIES)
    p.add_argument("--force", action="store_true")
    sub.add_parser("status")
    p = sub.add_parser("route")
    p.add_argument("path")
    p.add_argument("--purpose", default="")
    p.add_argument("--states", default="loaded")
    p.add_argument("--interactions", default="page")
    p.add_argument("--status", default="observed", choices=sorted(ROUTE_STATUSES))
    p.add_argument("--reason", default="")
    p = sub.add_parser("observe")
    p.add_argument("--route", default="")
    p.add_argument("--viewport", default="")
    p.add_argument("--state", default="")
    p.add_argument("--interaction", default="")
    p.add_argument("--cells", default="")
    p.add_argument("--kind", default="screenshot", choices=sorted(ARTIFACT_KINDS))
    p.add_argument("--artifact", default="")
    p.add_argument("--status", default="complete")
    p.add_argument("--reason", default="")
    p.add_argument("--phase", default="")
    sub.add_parser("matrix")
    p = sub.add_parser("approve")
    p.add_argument("--degraded", default="")
    p.add_argument("--rationale", default="")
    p.add_argument("--summary", default="")
    p = sub.add_parser("gate")
    p.add_argument("phase")
    p = sub.add_parser("reopen")
    p.add_argument("phase")
    p.add_argument("--reason", default="")
    p = sub.add_parser("verdict")
    p.add_argument("status", choices=("complete", "blocked"))
    p.add_argument("--summary", default="")
    p.add_argument("--issue", default="")
    sub.add_parser("guard")
    p = sub.add_parser("allow")
    p.add_argument("glob")
    p.add_argument("reason")
    p = sub.add_parser("begin-implementation")
    p.add_argument("--force", action="store_true")
    sub.add_parser("evidence")
    return ap


COMMANDS = {
    "init": cmd_init, "status": cmd_status, "route": cmd_route, "observe": cmd_observe,
    "matrix": cmd_matrix, "approve": cmd_approve, "gate": cmd_gate, "reopen": cmd_reopen,
    "verdict": cmd_verdict, "guard": cmd_guard, "allow": cmd_allow,
    "begin-implementation": cmd_begin, "evidence": cmd_evidence,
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
