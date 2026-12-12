#!/usr/bin/env python3
"""Structural validator for the google-oauth skill (stdlib only).

Checks: SKILL.md frontmatter (name matches the directory, description present, states when to
use the skill, under the platform limit), every relative link in the docs resolves and stays
inside the skill, every reference is linked from SKILL.md, every template the SKILL.md and
README name exists and is non-empty, the templates' own test files exist, and SKILL.md names the
security rules it claims to enforce.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESCRIPTION_LIMIT = 1024

REQUIRED_TEMPLATE_FILES = (
    "templates/server/app.mjs",
    "templates/server/oauth.mjs",
    "templates/server/sessions.mjs",
    "templates/server/config.mjs",
    "templates/server/store.mjs",
    "templates/server/server.mjs",
    "templates/server/package.json",
    "templates/server/.env.example",
    "templates/server/test/rules.test.mjs",
    "templates/server/test/flow.test.mjs",
    "templates/client/session.ts",
    "templates/client/session.test.ts",
)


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

    for rel in REQUIRED_TEMPLATE_FILES:
        path = ROOT / rel
        if not path.is_file() or not path.read_text().strip():
            problems.append(f"{rel} missing or empty")
    env = ROOT / "templates" / "server" / ".env.example"
    if env.is_file():
        text = env.read_text()
        for name in ("AUTH_PUBLIC_URL", "AUTH_ALLOWED_ORIGINS", "GOOGLE_CLIENT_ID",
                     "GOOGLE_CLIENT_SECRET"):
            if name not in text:
                problems.append(f".env.example does not document {name}")

    for needle in ("state", "email_verified", "sha256", "Authorization: Bearer",
                   "Access-Control-Allow-Origin"):
        if needle.lower() not in skill.lower():
            problems.append(f"SKILL.md does not mention {needle!r}")

    for ref in ("google-cloud.md", "configuration.md", "server-flow.md", "client-flow.md",
                "security.md", "testing.md", "failure-modes.md", "integration.md",
                "providers.md"):
        if not (ROOT / "references" / ref).is_file():
            problems.append(f"references/{ref} missing")
    return problems


def main() -> int:
    problems = validate()
    if problems:
        print("google-oauth validation FAILED:", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    print("google-oauth validation passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
