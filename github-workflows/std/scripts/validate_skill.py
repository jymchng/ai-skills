#!/usr/bin/env python3
"""Check the skill's structure. Run from anywhere: python3 scripts/validate_skill.py

Checks: SKILL.md frontmatter; every file SKILL.md or a reference names exists;
every reference and template is reachable from SKILL.md; label names are spelled
consistently; no file tells an agent to apply a decision label.
"""

from __future__ import annotations

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DISCOVERY = "emhancements"
DECISIONS = ("should-implement", "should-NOT-implement", "question")
EXPECTED_NAME = "std"


def main() -> int:
    problems: list[str] = []
    skill = ROOT / "SKILL.md"
    text = skill.read_text(encoding="utf-8")

    match = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not match:
        problems.append("SKILL.md: no frontmatter block")
    else:
        fields = dict(
            line.split(":", 1) for line in match.group(1).splitlines() if ":" in line
        )
        fields = {key.strip(): value.strip() for key, value in fields.items()}
        if fields.get("name") != EXPECTED_NAME:
            problems.append(f"SKILL.md: name is {fields.get('name')!r}, expected {EXPECTED_NAME!r}")
        if len(fields.get("description", "")) < 40:
            problems.append("SKILL.md: description missing or too short")
        if set(fields) - {"name", "description"}:
            problems.append(f"SKILL.md: unexpected frontmatter keys {sorted(set(fields) - {'name', 'description'})}")

    markdown = sorted(ROOT.rglob("*.md"))
    mentioned: set[str] = set()
    for path in markdown:
        body = path.read_text(encoding="utf-8")
        for ref in re.findall(r"`((?:references|templates|scripts|tests)/[\w./-]*)`", body):
            mentioned.add(ref)
            if not (ROOT / ref).exists():
                problems.append(f"{path.relative_to(ROOT)}: names missing file {ref}")
        # A file in references/ may name a sibling without the directory prefix.
        for ref in re.findall(r"`([\w-]+\.md)`", body):
            if ref in {"SKILL.md", "CONTRIBUTING.md", "AGENTS.md", "CLAUDE.md"}:
                continue
            candidates = [ROOT / "references" / ref, ROOT / "templates" / ref, ROOT / "tests" / ref]
            if not any(c.exists() for c in candidates):
                problems.append(f"{path.relative_to(ROOT)}: names missing file {ref}")

    for folder in ("references", "templates"):
        for path in sorted((ROOT / folder).glob("*.md")):
            rel = f"{folder}/{path.name}"
            if rel not in text and f"`{folder}/`" not in text:
                problems.append(f"SKILL.md does not point to {rel}")

    everything = {p: p.read_text(encoding="utf-8") for p in [*markdown, *ROOT.rglob("*.py")]}
    for path, body in everything.items():
        rel = path.relative_to(ROOT)
        if path.name == "validate_skill.py":
            continue
        for wrong in re.findall(r"`(should[-_ ]?not[-_ ]?implement)`", body, re.I):
            if wrong != "should-NOT-implement" and "Should-Not-Implement" not in wrong:
                problems.append(f"{rel}: reject label spelled {wrong!r}")
        for wrong in re.findall(r"`(should[-_ ]implement)`", body, re.I):
            if wrong != "should-implement":
                problems.append(f"{rel}: approve label spelled {wrong!r}")
        if re.search(r"--label enhancements?\b", body):
            problems.append(f"{rel}: a command uses 'enhancement(s)' as the discovery label")
        if re.search(r"--add-label[= ]\"?(should-implement|should-NOT-implement|question)", body):
            problems.append(f"{rel}: tells the agent to apply a decision label")

    joined = "\n".join(everything.values())
    for label in (DISCOVERY, *DECISIONS):
        if f"`{label}`" not in joined:
            problems.append(f"label `{label}` is never mentioned")

    for problem in problems:
        print("FAIL", problem)
    files = [p for p in ROOT.rglob("*") if p.is_file() and "__pycache__" not in p.parts]
    print(f"checked {len(files)} files, {len(mentioned)} file references: "
          + ("OK" if not problems else f"{len(problems)} problem(s)"))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
