"""The skill's own structure, metadata and shipped assets."""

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
    assert fm["name"] == "youtube-short"
    assert len(fm["description"]) <= validator.DESCRIPTION_LIMIT


def test_the_engine_ships_the_real_contract() -> None:
    runtime = (SKILL / "template" / "engine" / "runtime.js").read_text()
    # The one seek contract the renderer depends on.
    assert "__sceneSeek" in runtime and "__sceneReady" in runtime
    template = (SKILL / "template" / "engine" / "scene-template" / "index.html").read_text()
    assert 'id="scene"' in template
    tokens = (SKILL / "template" / "engine" / "design-system.css").read_text()
    assert "--color-accent" in tokens
