#!/usr/bin/env python3
"""Structural validator for the youtube-short skill (stdlib only).

Checks: SKILL.md frontmatter (name matches the directory, description present, states when to
use the skill, under the platform limit), every relative link resolves and stays inside the
skill, every reference is linked from SKILL.md, the template engine and catalogue exist and are
non-empty, the phase graph agrees with the engine constants, and the two review modules still
carry their fixed point counts.
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESCRIPTION_LIMIT = 1024

REQUIRED_TEMPLATE_FILES = (
    "template/engine/runtime.js",
    "template/engine/design-system.css",
    "template/engine/scene-template/index.html",
    "template/engine/scene-template/animation.js",
    "template/engine/scene-template/styles.css",
    "template/engine/react/scene-template.html",
    "template/engine/react/src/scene-entry.jsx",
    "template/engine/react/package.json",
    "template/catalogue.json",
)

REQUIRED_REFERENCES = (
    "brief.md", "research.md", "script.md", "storyboard.md", "resources.md", "assets.md",
    "engine.md", "scenes.md", "design-review.md", "accuracy-review.md", "narration.md",
    "rendering.md", "validation.md", "repair.md", "delivery.md",
)


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    sys.modules[name] = module
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    return module


def frontmatter(text: str) -> dict[str, str]:
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not m:
        return {}
    out = {}
    for line in m.group(1).splitlines():
        key, _, value = line.partition(":")
        out[key.strip()] = value.strip().strip('"')
    return out


def validate() -> list[str]:
    problems: list[str] = []
    skill = (ROOT / "SKILL.md").read_text()
    fm = frontmatter(skill)
    if fm.get("name") != ROOT.name:
        problems.append(f"frontmatter name {fm.get('name')!r} != directory {ROOT.name!r}")
    desc = fm.get("description", "")
    if not desc:
        problems.append("description missing")
    elif len(desc) > DESCRIPTION_LIMIT:
        problems.append(f"description is {len(desc)} chars, limit {DESCRIPTION_LIMIT}")
    elif "use when" not in desc.lower():
        problems.append("description must say when to use the skill")

    docs = [ROOT / "SKILL.md", ROOT / "README.md", *sorted((ROOT / "references").glob("*.md"))]
    for doc in docs:
        if not doc.is_file():
            problems.append(f"missing {doc.relative_to(ROOT)}")
            continue
        for target in re.findall(r"\]\(([^)#\s]+)(?:#[^)]*)?\)", doc.read_text()):
            if "://" in target or target.startswith("mailto:"):
                continue
            path = (doc.parent / target).resolve()
            if not path.is_relative_to(ROOT):
                problems.append(f"{doc.relative_to(ROOT)}: link escapes the skill: {target}")
            elif not path.exists():
                problems.append(f"{doc.relative_to(ROOT)}: broken link {target}")

    for ref in (ROOT / "references").glob("*.md"):
        if f"references/{ref.name}" not in skill:
            problems.append(f"references/{ref.name} is not linked from SKILL.md")
    for ref in REQUIRED_REFERENCES:
        if not (ROOT / "references" / ref).is_file():
            problems.append(f"references/{ref} missing")

    for rel in REQUIRED_TEMPLATE_FILES:
        path = ROOT / rel
        if not path.is_file() or not path.read_text().strip():
            problems.append(f"{rel} missing or empty")

    ys = load_module("ys", ROOT / "scripts" / "ys.py")
    if len(ys.PHASE_ORDER) != 15:
        problems.append(f"expected 15 phases, found {len(ys.PHASE_ORDER)}")
    for phase in ys.PHASE_ORDER:
        if phase not in ys.PHASE_ARTIFACTS:
            problems.append(f"phase {phase!r} has no artifact contract")
        if f"`gate {phase}`" not in skill:
            problems.append(f"SKILL.md does not document `gate {phase}`")
        if f"`{phase}`" not in skill:
            problems.append(f"SKILL.md does not mention phase `{phase}`")
    for command in ("init", "status", "gate", "review", "check", "verify-frames",
                    "verify-video", "deliver"):
        if f"ys.py {command}" not in skill:
            problems.append(f"SKILL.md does not document `ys.py {command}`")

    sys.path.insert(0, str(ROOT / "scripts"))
    try:
        design = load_module("scene_design", ROOT / "scripts" / "scene_design.py")
        accuracy = load_module("accuracy", ROOT / "scripts" / "accuracy.py")
    finally:
        sys.path.pop(0)
    if len(design.POINTS) != 10:
        problems.append(f"design review has {len(design.POINTS)} points, expected 10")
    if len(accuracy.POINTS) != 8:
        problems.append(f"accuracy review has {len(accuracy.POINTS)} points, expected 8")
    if not design.catalogue_ids():
        problems.append("the resource catalogue yields no ids")
    try:
        import json

        catalogue = json.loads((ROOT / "template" / "catalogue.json").read_text())
        entries = catalogue.get("resources", [])
        if len(entries) < 10:
            problems.append(f"catalogue has only {len(entries)} entries")
    except (OSError, ValueError) as exc:
        problems.append(f"template/catalogue.json is unreadable: {exc}")
    return problems


def main() -> int:
    problems = validate()
    if problems:
        print("youtube-short validation FAILED:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    print("youtube-short validation passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
