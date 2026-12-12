"""The skill's own structure: frontmatter, links, templates."""

from __future__ import annotations

import importlib.util
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("validate_skill", SKILL / "scripts" / "validate_skill.py")
validator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(validator)


def test_skill_validates_clean() -> None:
    assert validator.validate() == []


def test_description_under_limit() -> None:
    fm = validator.frontmatter((SKILL / "SKILL.md").read_text())
    assert fm["name"] == "google-oauth"
    assert len(fm["description"]) <= validator.DESCRIPTION_LIMIT


def test_every_template_documents_its_own_tests() -> None:
    server = (SKILL / "templates" / "server" / "package.json").read_text()
    assert "node --test" in server
    assert (SKILL / "templates" / "client" / "session.test.ts").is_file()
