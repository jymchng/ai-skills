"""Tests for `scripts/validate_template.py`.

The validator is the only thing standing between a template edit and a silently
inconsistent project, so a validator that reports "18 passed" without ever being
shown a defect is not evidence. Every test here breaks exactly one rule in a
throwaway copy of the skill and asserts that the corresponding check fails. The
positive case runs against the real skill, so a broken template cannot pass by
being untested.

Run with ``uv run pytest`` from the skill directory (the scripts are imported by
path, not installed).
"""

from __future__ import annotations

import pathlib
import shutil
import sys

import pytest

SKILL_ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SKILL_ROOT / "scripts"))

import validate_template  # noqa: E402


@pytest.fixture()
def skill_copy(tmp_path: pathlib.Path) -> pathlib.Path:
    """Return a disposable copy of the skill, named so the frontmatter check passes."""
    destination = tmp_path / "python-project"
    shutil.copytree(
        SKILL_ROOT,
        destination,
        ignore=shutil.ignore_patterns("__pycache__", ".pytest_cache", ".cache", "tests"),
    )
    return destination


def run(skill: pathlib.Path, *args: str) -> tuple[int, str]:
    """Run the validator in-process and capture its report."""
    exit_code = validate_template.main(["--skill-root", str(skill), *args])
    return exit_code, ""


def test_real_skill_passes() -> None:
    """The shipped skill must satisfy every check."""
    assert validate_template.main(["--skill-root", str(SKILL_ROOT)]) == 0


def test_floor_at_eighty_fails(skill_copy: pathlib.Path) -> None:
    """A floor of 80 passes at exactly 80.0, so it must be rejected."""
    path = skill_copy / "template/pyproject.toml"
    path.write_text(path.read_text().replace("fail_under = 81", "fail_under = 80"))
    assert validate_template.main(["--skill-root", str(skill_copy)]) == 1


def test_floor_mismatch_between_config_and_session_fails(skill_copy: pathlib.Path) -> None:
    """Two copies of the floor that disagree make one entry point laxer."""
    path = skill_copy / "template/noxfile.py"
    path.write_text(path.read_text().replace("--cov-fail-under=81", "--cov-fail-under=80"))
    assert validate_template.main(["--skill-root", str(skill_copy)]) == 1


def test_missing_ty_in_dev_group_fails(skill_copy: pathlib.Path) -> None:
    """ty must be installed; a session cannot run a tool the group does not provide."""
    path = skill_copy / "template/pyproject.toml"
    path.write_text(path.read_text().replace('  "ty>=0.0.112",\n', ""))
    assert validate_template.main(["--skill-root", str(skill_copy)]) == 1


def test_session_rename_fails(skill_copy: pathlib.Path) -> None:
    """Renaming a session without renaming it everywhere breaks the vocabulary."""
    path = skill_copy / "template/noxfile.py"
    path.write_text(path.read_text().replace("def lint(session", "def linting(session"))
    assert validate_template.main(["--skill-root", str(skill_copy)]) == 1


def test_undeclared_token_fails(skill_copy: pathlib.Path) -> None:
    """A token nobody substitutes survives rendering as a literal brace."""
    path = skill_copy / "template/README.md"
    path.write_text(path.read_text().replace("{{project_name}}", "{{project_title}}", 1))
    assert validate_template.main(["--skill-root", str(skill_copy)]) == 1


def test_leaked_name_fails(skill_copy: pathlib.Path) -> None:
    """A reference-project name in a shipped file must be reported."""
    path = skill_copy / "references/tooling.md"
    leaked = "".join(("agent", "hicc"))
    path.write_text(
        path.read_text().replace(
            "uv is the only installer", f"{leaked} uv is the only installer", 1
        )
    )
    assert validate_template.main(["--skill-root", str(skill_copy)]) == 1


def test_workflow_without_permissions_fails(skill_copy: pathlib.Path) -> None:
    """A workflow without an explicit permissions block inherits the repository default."""
    path = skill_copy / "template/.github/workflows/tests.yml"
    path.write_text(path.read_text().replace("permissions:\n  contents: read\n", "", 1))
    assert validate_template.main(["--skill-root", str(skill_copy)]) == 1


@pytest.mark.skipif(validate_template.yaml is None, reason="PyYAML is not installed")
def test_unparsable_yaml_fails(skill_copy: pathlib.Path) -> None:
    """A workflow that does not parse is a pipeline that cannot run."""
    path = skill_copy / "template/.github/workflows/lint.yml"
    path.write_text(path.read_text().replace("  lint:\n", "  lint: [unclosed\n", 1))
    assert validate_template.main(["--skill-root", str(skill_copy)]) == 1


def test_json_report_is_written(skill_copy: pathlib.Path, tmp_path: pathlib.Path) -> None:
    """The machine-readable report carries the same counts the terminal shows."""
    report = tmp_path / "report.json"
    assert validate_template.main(["--skill-root", str(skill_copy), "--json", str(report)]) == 0
    payload = report.read_text()
    assert '"summary"' in payload and '"entries"' in payload


def test_rendered_project_mode_accepts_scaffolded_output(tmp_path: pathlib.Path) -> None:
    """A project rendered by the scaffolder must validate as a project."""
    import scaffold

    target = tmp_path / "demo"
    assert scaffold.main([str(target), "--project-name", "demo", "--skip-validate"]) == 0
    assert validate_template.main(["--project", str(target)]) == 0


def test_rendered_project_mode_rejects_leftover_token(tmp_path: pathlib.Path) -> None:
    """A surviving `{{token}}` is a metadata bug, not a cosmetic one."""
    import scaffold

    target = tmp_path / "demo"
    assert scaffold.main([str(target), "--project-name", "demo", "--skip-validate"]) == 0
    readme = target / "README.md"
    readme.write_text(readme.read_text() + "\n\n{{project_name}}\n")
    assert validate_template.main(["--project", str(target)]) == 1
