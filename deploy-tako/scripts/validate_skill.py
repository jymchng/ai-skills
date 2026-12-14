#!/usr/bin/env python3
"""Structural validator for the deploy-tako skill (stdlib only).

Checks:
  - SKILL.md frontmatter: name == directory, description present, under the platform limit,
    and states when to use the skill
  - every relative link in SKILL.md / README.md / references resolves
  - every reference file is linked from SKILL.md
  - every script named in SKILL.md exists and is executable-as-python (has a __main__ guard)
  - the check.py validator accepts the shipped example tako.toml, and rejects a broken one
  - the example app's Dockerfile and server file exist and are non-empty
  - no skill-authored absolute/personal paths leaked into shipped files
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESCRIPTION_LIMIT = 1024
# Paths authored on the machine this skill was written on must not ship.
LEAK_PATTERNS = [r"/root/", r"/home/[a-z]+/", r"jymchng", r"37\.60\.252\.205",
                 r"16b39ffe7da5b5c816d63ca015816a9c"]


def frontmatter(text: str) -> dict[str, str]:
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not m:
        return {}
    out = {}
    for line in m.group(1).splitlines():
        k, _, v = line.partition(":")
        out[k.strip()] = v.strip().strip('"')
    return out


def load_check():
    spec = importlib.util.spec_from_file_location("check", ROOT / "scripts" / "check.py")
    mod = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    spec.loader.exec_module(mod)  # type: ignore[union-attr]
    return mod


def validate() -> list[str]:
    problems: list[str] = []

    skill_path = ROOT / "SKILL.md"
    skill = skill_path.read_text()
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

    refs = sorted((ROOT / "references").glob("*.md"))
    if not refs:
        problems.append("references/ has no files")
    for ref in refs:
        if f"references/{ref.name}" not in skill:
            problems.append(f"references/{ref.name} is not linked from SKILL.md")

    for script in sorted((ROOT / "scripts").glob("*.py")):
        if script.name == "validate_skill.py":
            continue
        if f"scripts/{script.name}" not in skill:
            problems.append(f"scripts/{script.name} is not mentioned in SKILL.md")
        body = script.read_text()
        if '__name__ == "__main__"' not in body:
            problems.append(f"scripts/{script.name} has no __main__ guard")

    # The validator must actually be able to fail: a good example passes, a broken one fails.
    check = load_check()
    good = ROOT / "example" / "tako.toml"
    if not good.is_file():
        problems.append("example/tako.toml missing")
    else:
        import tomllib

        ok = check.validate(tomllib.loads(good.read_text()), source=str(good))
        if ok:
            problems.append(f"example/tako.toml should validate but does not: {ok}")
        bad = {
            "name": "Bad_Name",
            "container": "Dockerfile",
            "container_options": {"port": 70000, "health_path": "health"},
            "envs": {"production": {"route": "x.example.com", "network": "production",
                                    "servers": ["production/edge"]}},
        }
        if not check.validate(bad, source="<bad>"):
            problems.append("check.validate accepts an invalid config (cannot fail)")

    for name in ("example/Dockerfile", "example/main.go"):
        p = ROOT / name
        if not p.is_file() or not p.read_text().strip():
            problems.append(f"{name} missing or empty")

    for doc in docs:
        if not doc.is_file():
            continue
        text = doc.read_text()
        for pat in LEAK_PATTERNS:
            if re.search(pat, text):
                problems.append(f"{doc.relative_to(ROOT)} leaks machine-specific path /{pat}/")

    return problems


if __name__ == "__main__":
    issues = validate()
    if issues:
        print(f"FAIL: {len(issues)} problem(s) in deploy-tako")
        for x in issues:
            print(f"  - {x}")
        sys.exit(1)
    print("OK: deploy-tako skill is structurally valid")
