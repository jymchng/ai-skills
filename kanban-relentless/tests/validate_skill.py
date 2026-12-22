#!/usr/bin/env python3
"""Structural checks for the kanban-relentless skill (stdlib only)."""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILL = os.path.join(ROOT, "SKILL.md")
SECRET_PATTERNS = [
    r"sk-[A-Za-z0-9_\-]{16,}",
    r"gho_[A-Za-z0-9]{20,}",
    r"ghp_[A-Za-z0-9]{20,}",
    r"AKIA[0-9A-Z]{16}",
    r"-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----",
]
failures = []


def check(cond, message):
    if not cond:
        failures.append(message)


with open(SKILL, encoding="utf-8") as f:
    text = f.read()

m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
check(m is not None, "SKILL.md must start with YAML frontmatter")
if m:
    meta = m.group(1)
    nm = re.search(r"^name:\s*(\S+)\s*$", meta, re.M)
    desc = re.search(r"^description:\s*(.+)$", meta, re.M)
    check(nm is not None and nm.group(1) == os.path.basename(ROOT),
          "frontmatter name must match the directory name")
    check(desc is not None and len(desc.group(1)) > 40, "description must say when to use the skill")

# Local markdown links must exist.
for target in re.findall(r"\]\(([^)]+)\)", text):
    if re.match(r"^(https?:|mailto:|#)", target):
        continue
    path = os.path.normpath(os.path.join(ROOT, target.split("#", 1)[0]))
    check(os.path.exists(path), "broken local link: %s" % target)

# Shipped files must be non-empty.
for base, _, files in os.walk(ROOT):
    for name in files:
        p = os.path.join(base, name)
        check(os.path.getsize(p) > 0, "empty file: %s" % os.path.relpath(p, ROOT))

# No secrets anywhere in the skill.
for base, dirs, files in os.walk(ROOT):
    dirs[:] = [d for d in dirs if d not in (".git", "__pycache__")]
    for name in files:
        p = os.path.join(base, name)
        with open(p, encoding="utf-8", errors="ignore") as f:
            body = f.read()
        for pat in SECRET_PATTERNS:
            check(re.search(pat, body) is None,
                  "possible secret in %s (%s)" % (os.path.relpath(p, ROOT), pat))

if failures:
    for f in failures:
        print("FAIL:", f)
    sys.exit(1)
print("OK: kanban-relentless structure, links and secret scan passed")
