"""Tests for the optional docs chat (enabled only when OPENROUTER_FREE_API_KEY is set).

The chat must: appear only when asked for (or when the key is in the environment at scaffold time),
always target `openrouter/free`, keep the key on the server, stay hidden when disabled, and be
limited and grounded. Each guard has a test that breaks it and expects the validator to object.
"""

from __future__ import annotations

import pathlib
import sys

import pytest

SKILL = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SKILL / "scripts"))

import scaffold_website  # noqa: E402
import validate_website  # noqa: E402

ARGS = ["--project-name", "demo-lib", "--contact-email", "hello@example.com", "--version", "1.0.0", "--release-date", "2026-01-02"]
CHAT_ROUTE = "website/src/app/api/chat/route.ts"
CHAT_LIB = "website/src/lib/chat.ts"
CHAT_WIDGET = "website/src/components/site/chat-widget.tsx"


def scaffold(tmp_path: pathlib.Path, mode: str) -> pathlib.Path:
    target = tmp_path / f"proj-{mode}"
    assert scaffold_website.main([str(target), *ARGS, "--with-chat", mode]) == 0
    return target


def break_file(project: pathlib.Path, rel: str, old: str, new: str) -> validate_website.Report:
    path = project / rel
    text = path.read_text()
    assert old in text, f"{old!r} not found in {rel}; the test needs updating"
    path.write_text(text.replace(old, new))
    return validate_website.validate(project, template=False)


def test_overlay_validates_as_a_template() -> None:
    report = validate_website.validate(SKILL / "template", template=True)
    assert report.failed == []
    assert any(line.startswith("chat-model-pinned") for line in report.passed)


def test_chat_yes_installs_and_validates(tmp_path: pathlib.Path) -> None:
    project = scaffold(tmp_path, "yes")
    assert (project / CHAT_ROUTE).is_file() and (project / CHAT_WIDGET).is_file()
    assert "<ChatWidget />" in (project / "website/src/app/layout.tsx").read_text()
    report = validate_website.validate(project, template=False)
    assert report.failed == []


def test_chat_no_leaves_no_trace(tmp_path: pathlib.Path) -> None:
    project = scaffold(tmp_path, "no")
    assert not (project / CHAT_ROUTE).exists()
    assert "ChatWidget" not in (project / "website/src/app/layout.tsx").read_text()
    report = validate_website.validate(project, template=False)
    assert report.failed == [] and any(s.startswith("chat:") for s in report.skipped)


def test_chat_auto_follows_the_environment(tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OPENROUTER_FREE_API_KEY", raising=False)
    assert not (scaffold(tmp_path / "a", "auto") / CHAT_ROUTE).exists()
    monkeypatch.setenv("OPENROUTER_FREE_API_KEY", "   ")
    assert not (scaffold(tmp_path / "b", "auto") / CHAT_ROUTE).exists(), "a blank key must not enable chat"
    monkeypatch.setenv("OPENROUTER_FREE_API_KEY", "dummy")
    assert (scaffold(tmp_path / "c", "auto") / CHAT_ROUTE).is_file()


def test_the_key_value_never_lands_in_the_project(tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch) -> None:
    secret = "sk-or-v1-" + "a" * 40
    monkeypatch.setenv("OPENROUTER_FREE_API_KEY", secret)
    project = scaffold(tmp_path, "auto")
    assert (project / CHAT_ROUTE).is_file()
    for path in project.rglob("*"):
        if path.is_file():
            assert secret not in path.read_text(errors="ignore"), path


@pytest.mark.parametrize(
    ("rel", "old", "new", "rule"),
    [
        (CHAT_LIB, 'CHAT_MODEL = "openrouter/free"', 'CHAT_MODEL = "some/other-model"', "chat-model-pinned"),
        (CHAT_ROUTE, "model: CHAT_MODEL,\n        stream", "model: parsed.data.model,\n        stream", "chat-model-pinned"),
        (CHAT_ROUTE, "  version: z.string()", "  model: z.string().optional(),\n  version: z.string()", "chat-model-not-client-controlled"),
        (CHAT_WIDGET, "if (!enabled) return null;", "", "chat-widget-hidden-when-disabled"),
        (CHAT_ROUTE, "if (!chatEnabled())", "if (false)", "chat-disabled-without-key"),
        (CHAT_LIB, "process.env.OPENROUTER_FREE_API_KEY", "process.env.NEXT_PUBLIC_OPENROUTER_KEY", "chat-key-server-only"),
        (CHAT_ROUTE, "rateLimited(clientId(request))", "false", "chat-limits"),
        (CHAT_LIB, "Answer ONLY", "Answer", "chat-grounded"),
        ("website/.env.example", "OPENROUTER_FREE_API_KEY=\n", "OPENROUTER_FREE_API_KEY=sk-or-v1-" + "b" * 20 + "\n", "chat-env-example"),
    ],
)
def test_chat_rules_catch_regressions(tmp_path: pathlib.Path, rel: str, old: str, new: str, rule: str) -> None:
    report = break_file(scaffold(tmp_path, "yes"), rel, old, new)
    assert any(line.startswith(rule) for line in report.failed), report.failed


def test_chat_installed_but_unmounted_is_flagged(tmp_path: pathlib.Path) -> None:
    project = scaffold(tmp_path, "yes")
    layout = project / "website/src/app/layout.tsx"
    layout.write_text(layout.read_text().replace("<ChatWidget />", ""))
    report = validate_website.validate(project, template=False)
    assert any(line.startswith("chat-mounted") for line in report.failed)


def test_chat_with_missing_files_is_flagged(tmp_path: pathlib.Path) -> None:
    project = scaffold(tmp_path, "yes")
    (project / CHAT_LIB).unlink()
    report = validate_website.validate(project, template=False)
    assert any(line.startswith("chat-files-complete") for line in report.failed)
