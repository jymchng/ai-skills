#!/usr/bin/env python3
"""Structural validator for the deploy-tako skill (stdlib only).

Checks:
  - SKILL.md frontmatter: name == directory, description present, under the platform limit,
    and states when to use the skill
  - every relative link in SKILL.md / README.md / references resolves
  - every reference file is linked from SKILL.md
  - every `scripts/<name>`, `references/<name>`, `example/<name>` path claimed in
    SKILL.md / README.md exists and is non-empty (ship what you claim)
  - every shipped script compiles, has a __main__ guard, and is listed in SKILL.md
  - check.py accepts the example tako.toml and rejects a broken one (validator can fail)
  - no machine-specific leaks (author home paths, private IPs, real network IDs) in ANY
    shipped file, scanned by pattern rather than by embedding real values
  - the example app's Dockerfile and server file exist and are non-empty
"""

from __future__ import annotations

import importlib.util
import re
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESCRIPTION_LIMIT = 1024
# Patterns only; never embed real identifiers/addresses here (that would ship them).
LEAK_PATTERNS = [
    (r"/root/", "an author home path"),
    (r"/home/[A-Za-z0-9._-]+/", "an author home path"),
    (r"\b(?:\d{1,3}\.){3}\d{1,3}\b", "a literal IPv4 address"),
    (r"\b[0-9a-f]{32}\b", "a literal 32-char hex identifier (network ID)"),
]
# The example tako.toml uses one obvious placeholder network ID and a documentation route.
ALLOWED_HEX_LITERALS = {"0123456789abcdef0123456789abcdef"}
# Generic, non-identifying addresses that legitimately appear in docs/code.
ALLOWED_IP_LITERALS = {"0.0.0.0", "127.0.0.1", "127.77.0.1"}


def frontmatter(text: str) -> dict[str, str]:
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not m:
        return {}
    out: dict[str, str] = {}
    for line in m.group(1).splitlines():
        k, _, v = line.partition(":")
        out[k.strip()] = v.strip().strip('"')
    return out


def load_check():
    spec = importlib.util.spec_from_file_location("check", ROOT / "scripts" / "check.py")
    mod = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    spec.loader.exec_module(mod)  # type: ignore[union-attr]
    return mod


def shipped_files() -> list[Path]:
    out: list[Path] = []
    for p in ROOT.rglob("*"):
        if p.is_dir():
            continue
        if "__pycache__" in p.parts or p.suffix == ".pyc":
            continue
        out.append(p)
    return sorted(out)


def validate() -> list[str]:
    problems: list[str] = []

    skill_path = ROOT / "SKILL.md"
    if not skill_path.is_file():
        return ["SKILL.md is missing"]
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

    # Ship what you claim: every scripts/…, references/…, example/… path named in the docs exists.
    claimed = set()
    for doc in docs:
        if not doc.is_file():
            continue
        for rel in re.findall(r"\b((?:scripts|references|example|tests)/[A-Za-z0-9_./-]+)", doc.read_text()):
            claimed.add(rel.rstrip(".,;:`)'\""))
    for rel in sorted(claimed):
        p = ROOT / rel
        if not p.exists():
            problems.append(f"claimed path {rel} does not exist")
        elif p.is_file() and not p.read_text().strip():
            problems.append(f"claimed path {rel} is empty")

    for script in sorted((ROOT / "scripts").glob("*.py")):
        if script.name == "validate_skill.py":
            continue
        if f"scripts/{script.name}" not in skill:
            problems.append(f"scripts/{script.name} is not mentioned in SKILL.md")
        body = script.read_text()
        if '__name__ == "__main__"' not in body:
            problems.append(f"scripts/{script.name} has no __main__ guard")
        try:
            compile(body, str(script), "exec")
        except SyntaxError as exc:
            problems.append(f"scripts/{script.name} does not compile: {exc}")

    tests_dir = ROOT / "tests"
    if not tests_dir.is_dir() or not any(tests_dir.glob("test_*.py")):
        problems.append("tests/ has no test_*.py")

    check = load_check()
    good = ROOT / "example" / "tako.toml"
    if not good.is_file():
        problems.append("example/tako.toml missing")
    else:
        ok = check.validate(tomllib.loads(good.read_text()))
        if ok:
            problems.append(f"example/tako.toml should validate but does not: {ok}")
        bad = {
            "name": "Bad_Name",
            "container": "Dockerfile",
            "container_options": {"sdk": False, "port": 70000, "health_path": "health"},
            "envs": {"production": {"route": "https://bad.example.com",
                                    "network": "production",
                                    "servers": ["production/edge"]}},
        }
        if not check.validate(bad):
            problems.append("check.validate accepts an invalid config (cannot fail)")

    for name in ("example/Dockerfile", "example/main.go"):
        p = ROOT / name
        if not p.is_file() or not p.read_text().strip():
            problems.append(f"{name} missing or empty")

    # Leak scan across every shipped file, by pattern.
    for p in shipped_files():
        try:
            text = p.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        rel = p.relative_to(ROOT)
        if rel.as_posix() == "scripts/validate_skill.py" and p.name == "validate_skill.py":
            # This file contains the patterns themselves.
            continue
        for pat, label in LEAK_PATTERNS:
            for m in re.finditer(pat, text):
                val = m.group(0)
                if label.startswith("a literal 32-char") and val in ALLOWED_HEX_LITERALS:
                    continue
                if label == "a literal IPv4 address" and val in ALLOWED_IP_LITERALS:
                    continue
                problems.append(f"{rel} contains {label}: {val!r}")

    return problems


if __name__ == "__main__":
    issues = validate()
    if issues:
        print(f"FAIL: {len(issues)} problem(s) in deploy-tako")
        for x in issues:
            print(f"  - {x}")
        sys.exit(1)
    print("OK: deploy-tako skill is structurally valid")
