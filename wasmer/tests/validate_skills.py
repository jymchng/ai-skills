#!/usr/bin/env python3
"""Structural validator for the wasmer-edge-* skills.

Standard library only. Checks the invariants this repository enforces on every skill
(see ../../AGENTS.md):

  1. SKILL.md exists, has YAML frontmatter, and a `name:` matching its directory.
  2. `description:` states *when* to use the skill (contains "Use when") and fits the
     platform limit.
  3. Every `references/foo.md` linked from SKILL.md exists, is non-empty, and no
     reference file is orphaned (present but never linked).
  4. Sibling skills named in a description exist as directories.
  5. No file leaks the authoring environment: absolute paths, personal or account
     names, live hostnames, credentials.

Usage:
    python3 validate_skills.py [skills-root]

Exit code 0 when every check passes, 1 otherwise. Prints one line per failure.
"""

from __future__ import annotations

import os
import re
import sys

DESCRIPTION_LIMIT = 1024
REQUIRED_LICENSE = "MIT"

# Strings that must never appear in anything shipped from this skill set.
LEAK_PATTERNS = [
    (re.compile(r"/root/"), "absolute home path"),
    (re.compile(r"bnbchad90|unkernel|pyapps|larpable|bengt"), "account or namespace name"),
    # A live managed-database host carries the tenant id in the subdomain, e.g.
    # psql.fr-roub1.<tenant>.wasmernet.com. The documented placeholder form
    # psql.<region>.wasmernet.com is fine and deliberately allowed.
    (re.compile(r"(psql|db)\.[a-z0-9-]+\.[a-z0-9-]+\.wasmernet\.com"),
     "live database hostname"),
    (re.compile(r"s3[as]k_[0-9a-f]{16,}"), "S3 access/secret key"),
    (re.compile(r"pw_[A-Za-z0-9]{16,}"), "database password"),
    (re.compile(r"da_[A-Za-z0-9]{12,}"), "app id"),
    (re.compile(r"dav_[A-Za-z0-9]{12,}"), "app version id"),
]

LINK_RE = re.compile(r"\]\((references/[^)\s]+)\)")


def parse_frontmatter(text: str) -> dict[str, str] | None:
    if not text.startswith("---\n"):
        return None
    end = text.find("\n---\n", 4)
    if end == -1:
        return None
    fields: dict[str, str] = {}
    for line in text[4:end].splitlines():
        m = re.match(r"^([a-z_]+):\s*(.*)$", line)
        if not m:
            continue
        key, value = m.group(1), m.group(2)
        if value.startswith('"'):
            value = value.strip('"')
        fields[key] = value
    return fields


def check_skill(root: str, name: str, failures: list[str]) -> None:
    skill_dir = os.path.join(root, name)
    skill_md = os.path.join(skill_dir, "SKILL.md")
    if not os.path.isfile(skill_md):
        failures.append(f"{name}: SKILL.md missing")
        return

    text = open(skill_md, encoding="utf-8").read()
    fm = parse_frontmatter(text)
    if fm is None:
        failures.append(f"{name}: SKILL.md has no YAML frontmatter")
        return

    if fm.get("name") != name:
        failures.append(
            f"{name}: frontmatter name {fm.get('name')!r} does not match directory"
        )

    desc = fm.get("description", "")
    if not desc:
        failures.append(f"{name}: description missing")
    else:
        if "use when" not in desc.lower():
            failures.append(f"{name}: description does not state when to use the skill")
        if len(desc) > DESCRIPTION_LIMIT:
            failures.append(
                f"{name}: description is {len(desc)} chars, limit {DESCRIPTION_LIMIT}"
            )

    if fm.get("license") != REQUIRED_LICENSE:
        failures.append(f"{name}: license must be {REQUIRED_LICENSE}")

    referenced = set()
    for rel in LINK_RE.findall(text):
        referenced.add(rel)
        path = os.path.join(skill_dir, rel)
        if not os.path.isfile(path):
            failures.append(f"{name}: SKILL.md links missing {rel}")
        elif os.path.getsize(path) < 200:
            failures.append(f"{name}: {rel} is suspiciously small (placeholder?)")

    refs_dir = os.path.join(skill_dir, "references")
    if os.path.isdir(refs_dir):
        for ref in sorted(os.listdir(refs_dir)):
            if not ref.endswith(".md"):
                continue
            rel = f"references/{ref}"
            if rel not in referenced:
                failures.append(f"{name}: {rel} exists but is never linked from SKILL.md")

    for sibling in re.findall(r"`(wasmer-edge-[a-z-]+)`", desc):
        if not os.path.isdir(os.path.join(root, sibling)):
            failures.append(f"{name}: description references unknown skill {sibling}")

    for dirpath, _dirnames, filenames in os.walk(skill_dir):
        for filename in filenames:
            path = os.path.join(dirpath, filename)
            blob = open(path, encoding="utf-8", errors="replace").read()
            for pattern, label in LEAK_PATTERNS:
                m = pattern.search(blob)
                if m:
                    rel = os.path.relpath(path, root)
                    failures.append(f"{rel}: leaks {label} ({m.group(0)!r})")


def main(argv: list[str]) -> int:
    root = argv[1] if len(argv) > 1 else os.path.dirname(
        os.path.dirname(os.path.abspath(__file__))
    )
    skills = sorted(
        d
        for d in os.listdir(root)
        if d.startswith("wasmer-edge-") and os.path.isdir(os.path.join(root, d))
    )
    if not skills:
        print(f"error: no wasmer-edge-* skills found under {root}")
        return 1

    failures: list[str] = []
    for name in skills:
        check_skill(root, name, failures)

    if failures:
        for line in failures:
            print(f"FAIL {line}")
        print(f"\n{len(failures)} problem(s) across {len(skills)} skill(s)")
        return 1

    print(f"OK {len(skills)} skills validated under {root}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
