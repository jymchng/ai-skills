"""Tests for the project-website skill: scaffolder, validator, release helper.

Run:  python3 -m pytest project-website/tests -q

No network and no node needed. The deploy script's --dry-run is exercised only
when `node` is on PATH. Every test renders into a tmp_path, never the skill.
"""

from __future__ import annotations

import json
import pathlib
import re
import shutil
import subprocess
import sys

import pytest

SKILL = pathlib.Path(__file__).resolve().parent.parent
SCRIPTS = SKILL / "scripts"
sys.path.insert(0, str(SCRIPTS))

import scaffold_website  # noqa: E402
import validate_website  # noqa: E402

ARGS = [
    "--project-name", "demo-lib",
    "--description", 'Helpers for "quoted" things.',
    "--tagline", "Typed helpers",
    "--repo-url", "https://example.com/me/demo-lib",
    "--site-url", "https://demo.example.com",
    "--install-command", "uv add demo-lib",
    "--language", "python",
    "--runtime-support", "Python 3.11+",
    "--contact-email", "hello@example.com",
    "--version", "1.0.0",
    "--release-date", "2026-01-02",
]


@pytest.fixture()
def project(tmp_path: pathlib.Path) -> pathlib.Path:
    target = tmp_path / "proj"
    assert scaffold_website.main([str(target), *ARGS]) == 0
    return target


def test_template_validates() -> None:
    report = validate_website.validate(SKILL / "template", template=True)
    assert report.failed == []


def test_scaffold_renders_a_valid_project(project: pathlib.Path) -> None:
    report = validate_website.validate(project, template=False)
    assert report.failed == []
    config = (project / "website/src/site.config.ts").read_text()
    assert 'name: "demo-lib"' in config
    assert "uv add demo-lib" in config
    # a double quote in the description must not break the TS string
    assert 'Helpers for \\"quoted\\" things.' in config
    versions = json.loads((project / "website/versions.json").read_text())
    assert versions == [
        {"version": "1.0.0", "status": "latest", "released": "2026-01-02", "title": "Initial release"}
    ]


def test_no_token_survives_rendering(project: pathlib.Path) -> None:
    for path in project.rglob("*"):
        if path.is_file() and path.suffix in {".md", ".ts", ".tsx", ".json", ".jsonc", ".toml", ".yml"}:
            assert not re.search(r"\{\{\w+\}\}", path.read_text()), path


def test_refuses_to_merge_into_an_existing_site(project: pathlib.Path) -> None:
    with pytest.raises(SystemExit, match="already exists"):
        scaffold_website.main([str(project), *ARGS])


def test_never_overwrites_existing_files(tmp_path: pathlib.Path, capsys: pytest.CaptureFixture[str]) -> None:
    target = tmp_path / "proj"
    (target / "docs").mkdir(parents=True)
    (target / "docs" / "index.md").write_text("# mine\n")
    (target / "netlify.toml").write_text("# mine\n")
    assert scaffold_website.main([str(target), *ARGS]) == 0
    assert (target / "docs" / "index.md").read_text() == "# mine\n"
    assert (target / "netlify.toml").read_text() == "# mine\n"
    out = capsys.readouterr().out
    assert "skipped (already exists, merge by hand): docs/index.md" in out


def test_refuses_the_skill_directory() -> None:
    with pytest.raises(SystemExit, match="skill directory"):
        scaffold_website.main([str(SKILL / "scratch"), *ARGS])


def test_dry_run_writes_nothing(tmp_path: pathlib.Path) -> None:
    target = tmp_path / "proj"
    scaffold_website.main([str(target), *ARGS, "--dry-run"])
    assert not target.exists()


def test_bad_project_name_is_rejected(tmp_path: pathlib.Path) -> None:
    with pytest.raises(SystemExit, match="invalid --project-name"):
        scaffold_website.main([str(tmp_path / "p"), "--project-name", "bad name!", "--contact-email", "a@b.co"])


# --- the validator must actually catch each non-negotiable being removed -----------------


def _break(project: pathlib.Path, rel: str, old: str, new: str) -> validate_website.Report:
    path = project / rel
    text = path.read_text()
    assert old in text, f"{old!r} not found in {rel}; the test needs updating"
    path.write_text(text.replace(old, new))
    return validate_website.validate(project, template=False)


@pytest.mark.parametrize(
    ("rel", "old", "new", "rule"),
    [
        ("website/src/app/docs/[version]/[slug]/page.tsx", "VersionBadge", "Nothing", "version-tag-on-doc-page"),
        ("website/src/app/docs/[version]/[slug]/page.tsx", "DocCopyButton", "Nothing", "copy-control-on-doc-page"),
        ("website/src/app/api/docs/[version]/[slug]/route.ts", "text/markdown", "text/plain", "raw-markdown-endpoint"),
        ("website/src/components/site/site-header.tsx", "MobileNav", "Nothing", "mobile-header-nav"),
        ("website/src/app/docs/[version]/layout.tsx", "MobileDocsNav", "Nothing", "mobile-docs-nav"),
        ("website/src/app/globals.css", "overflow-x: clip", "overflow-x: visible", "overflow-safety-net"),
        (".github/workflows/website.yml", "check:mobile", "check", "mobile-gate-in-ci"),
        ("netlify.toml", 'publish = "website/.next"', 'publish = ".next"', "netlify"),
    ],
)
def test_validator_catches_regressions(project: pathlib.Path, rel: str, old: str, new: str, rule: str) -> None:
    report = _break(project, rel, old, new)
    assert any(line.startswith(rule) for line in report.failed), report.failed


def test_validator_flags_foreign_project_names(project: pathlib.Path) -> None:
    leaked = "mj" + "di"
    (project / "docs" / "index.md").write_text(f"# x\n\nwelcome to {leaked}\n")
    report = validate_website.validate(project, template=False)
    assert any(line.startswith("no-foreign-project-names") for line in report.failed)


def test_validator_flags_nav_drift(project: pathlib.Path) -> None:
    (project / "docs" / "extra.md").write_text("# Extra\n")
    report = validate_website.validate(project, template=False)
    assert any(line.startswith("nav-lists-every-page") for line in report.failed)


def test_archived_version_needs_a_snapshot(project: pathlib.Path) -> None:
    versions = [
        {"version": "2.0.0", "status": "latest", "released": "2026-02-01", "title": "Two"},
        {"version": "1.0.0", "status": "archived", "released": "2026-01-02", "title": "One"},
    ]
    (project / "website/versions.json").write_text(json.dumps(versions))
    report = validate_website.validate(project, template=False)
    assert any(line.startswith("snapshot-1.0.0") for line in report.failed)


# --- release_docs.py -----------------------------------------------------------------------


@pytest.mark.skipif(shutil.which("git") is None, reason="git not installed")
def test_release_docs_freezes_the_tagged_docs(project: pathlib.Path) -> None:
    def git(*a: str) -> None:
        subprocess.run(["git", "-C", str(project), *a], check=True, capture_output=True)

    git("init", "-q", "-b", "main")
    git("-c", "user.name=t", "-c", "user.email=t@t", "add", "-A")
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "1.0.0")
    git("tag", "v1.0.0")
    (project / "docs" / "index.md").write_text("# Changed after the tag\n")

    script = project / "website/scripts/release_docs.py"
    done = subprocess.run(
        [sys.executable, "-I", str(script), "2.0.0", "--title", "Two", "--date", "2026-03-04"],
        capture_output=True, text=True, check=False,
    )
    assert done.returncode == 0, done.stderr + done.stdout
    frozen = (project / "website/content/docs/1.0.0/index.md").read_text()
    assert "Changed after the tag" not in frozen, "snapshot must come from the tag, not the working tree"
    versions = json.loads((project / "website/versions.json").read_text())
    assert [v["version"] for v in versions] == ["2.0.0", "1.0.0"]
    assert [v["status"] for v in versions] == ["latest", "archived"]
    assert validate_website.validate(project, template=False).failed == []

    again = subprocess.run(
        [sys.executable, "-I", str(script), "2.0.0", "--title", "Two"],
        capture_output=True, text=True, check=False,
    )
    assert again.returncode != 0 and "already exists" in again.stderr


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_deploy_script_dry_run(project: pathlib.Path) -> None:
    deploy = project / "website/scripts/deploy.mjs"
    for target, expect in [("netlify", "netlify deploy --build"), ("cloudflare", "wrangler deploy"), ("wasmer", "wasmer deploy")]:
        out = subprocess.run(["node", str(deploy), target, "--dry-run"], capture_output=True, text=True, check=False)
        assert out.returncode == 0, out.stderr
        assert expect in out.stdout
    bad = subprocess.run(["node", str(deploy), "nope"], capture_output=True, text=True, check=False)
    assert bad.returncode == 2
