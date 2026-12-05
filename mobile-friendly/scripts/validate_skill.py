#!/usr/bin/env python3
"""Structural validator for the mobile-friendly skill (stdlib only).

Checks: SKILL.md frontmatter (name matches directory, description present and under the
platform limit), every relative link in SKILL.md/README.md/references resolves, every template
named by scripts/mf.py exists and is non-empty, every reference is linked from SKILL.md, and the
workflow table names all twelve phases and gates.
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESCRIPTION_LIMIT = 1024


def load_mf():
    spec = importlib.util.spec_from_file_location("mf", ROOT / "scripts" / "mf.py")
    module = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    return module


def frontmatter(text: str) -> dict[str, str]:
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not m:
        return {}
    out = {}
    for line in m.group(1).splitlines():
        k, _, v = line.partition(":")
        out[k.strip()] = v.strip().strip('"')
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

    mf = load_mf()
    for tpl in set(mf.TEMPLATE_FOR.values()):
        p = ROOT / "templates" / tpl
        if not p.is_file() or not p.read_text().strip():
            problems.append(f"templates/{tpl} missing or empty")
    for p in (ROOT / "templates").glob("*.md"):
        if p.name not in set(mf.TEMPLATE_FOR.values()):
            problems.append(f"templates/{p.name} is not used by scripts/mf.py (placeholder?)")

    for n in range(12):
        if f"`gate {n}`" not in skill:
            problems.append(f"SKILL.md does not mention `gate {n}`")
    for name in mf.PURPOSE:
        if not any(name in files for _, files, _ in mf.LAYOUT.values()):
            problems.append(f"mf.PURPOSE names unknown file {name}")
    return problems


def main() -> int:
    problems = validate()
    if problems:
        print("mobile-friendly validation FAILED:", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    print("mobile-friendly validation passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
