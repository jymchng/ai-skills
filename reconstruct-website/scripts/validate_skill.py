#!/usr/bin/env python3
"""Structural validator for the reconstruct-website skill (stdlib only).

Checks: SKILL.md frontmatter (name matches the directory, description present, states when
to use the skill, and is under the platform limit), every relative link in the docs resolves,
every reference is linked from SKILL.md, every template named by scripts/rw.py exists and is
non-empty with no orphan templates, the phase graph is internally consistent, and SKILL.md
names the workflow commands and phases it claims.
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESCRIPTION_LIMIT = 1024


def load_rw():
    spec = importlib.util.spec_from_file_location("rw", ROOT / "scripts" / "rw.py")
    module = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    # Register before execution: dataclasses resolves annotations through
    # ``sys.modules`` on newer interpreters.
    sys.modules["rw"] = module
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
            if not (doc.parent / target).resolve().exists():
                problems.append(f"{doc.relative_to(ROOT)}: broken link {target}")

    for ref in (ROOT / "references").glob("*.md"):
        if f"references/{ref.name}" not in skill:
            problems.append(f"references/{ref.name} is not linked from SKILL.md")

    rw = load_rw()
    used = set(rw.TEMPLATE_FOR.values())
    for tpl in used:
        p = ROOT / "templates" / tpl
        if not p.is_file() or not p.read_text().strip():
            problems.append(f"templates/{tpl} missing or empty")
    for p in (ROOT / "templates").glob("*.md"):
        if p.name not in used:
            problems.append(f"templates/{p.name} is not used by scripts/rw.py (placeholder?)")

    # Phase graph consistency.
    for name, phase in rw.PHASES.items():
        if phase.name != name:
            problems.append(f"phase key {name!r} disagrees with its name {phase.name!r}")
        for doc in phase.docs:
            if doc not in rw.PURPOSE:
                problems.append(f"phase {name!r} doc {doc!r} has no purpose note")
        if not phase.profiles:
            problems.append(f"phase {name!r} belongs to no profile")
        if not phase.artifacts:
            problems.append(f"phase {name!r} declares no artifacts")
    if rw.ORDER[0] != "init" or rw.ORDER[-1] != "final_validation":
        problems.append("phase order must start with init and end with final_validation")
    if len(set(rw.ORDER)) != len(rw.ORDER):
        problems.append("phase order contains duplicates")
    if "research_gate" not in rw.ORDER:
        problems.append("phase order must contain research_gate")
    if rw.ORDER.index("research_gate") > rw.ORDER.index("bootstrap"):
        problems.append("research_gate must precede bootstrap")
    for name in rw.ORDER:
        if f"`{name}`" not in skill and name not in {"final_validation"}:
            problems.append(f"SKILL.md does not mention phase `{name}`")

    for command in ("init", "status", "route", "observe", "matrix", "approve", "gate",
                    "reopen", "begin-implementation", "verdict"):
        if f"rw.py {command}" not in skill:
            problems.append(f"SKILL.md does not document `rw.py {command}`")
    for name in rw.PURPOSE:
        if name not in {doc for phase in rw.PHASES.values() for doc in phase.docs}:
            problems.append(f"rw.PURPOSE names unknown file {name}")
    return problems


def main() -> int:
    problems = validate()
    if problems:
        print("reconstruct-website validation FAILED:", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    print("reconstruct-website validation passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
