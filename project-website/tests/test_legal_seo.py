"""Tests for the footer/legal pages, Open Graph metadata, logo, DEPLOYMENT.md and CHANGELOG.md rules.

Each rule has a test that removes the behaviour and expects the validator to object, so the rule
cannot rot into a no-op.
"""

from __future__ import annotations

import pathlib
import sys

import pytest

SKILL = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SKILL / "scripts"))

import scaffold_website  # noqa: E402
import validate_website  # noqa: E402

ARGS = [
    "--project-name", "demo-lib",
    "--description", 'Helpers for "quoted" things.',
    "--contact-email", "hello@example.com",
    "--version", "1.0.0",
    "--release-date", "2026-01-02",
    "--with-chat", "no",
]
SRC = "website/src"


@pytest.fixture()
def project(tmp_path: pathlib.Path) -> pathlib.Path:
    target = tmp_path / "proj"
    assert scaffold_website.main([str(target), *ARGS]) == 0
    return target


def broken(project: pathlib.Path, rel: str, old: str, new: str) -> validate_website.Report:
    path = project / rel
    text = path.read_text()
    assert old in text, f"{old!r} not found in {rel}; the test needs updating"
    path.write_text(text.replace(old, new))
    return validate_website.validate(project, template=False)


def test_scaffolded_project_passes_and_warns_about_launch_blockers(project: pathlib.Path) -> None:
    report = validate_website.validate(project, template=False)
    assert report.failed == []
    assert any(w.startswith("logo-placeholder") for w in report.warnings)
    assert any(w.startswith("legal-unreviewed") for w in report.warnings)


def test_all_four_pages_and_footer_exist(project: pathlib.Path) -> None:
    for route in ("terms-of-service", "privacy-policy", "info", "contact"):
        assert (project / SRC / "app" / route / "page.tsx").is_file(), route
    footer = (project / SRC / "components/site/site-footer.tsx").read_text()
    for route in ("/terms-of-service", "/privacy-policy", "/info", "/contact"):
        assert f'"{route}"' in footer


def test_contact_email_is_required(tmp_path: pathlib.Path) -> None:
    with pytest.raises(SystemExit):
        scaffold_website.main([str(tmp_path / "p"), "--project-name", "demo"])
    with pytest.raises(SystemExit, match="not an email"):
        scaffold_website.main([str(tmp_path / "p"), "--project-name", "demo", "--contact-email", "nope"])


def test_markdown_gets_raw_text_not_js_escapes(project: pathlib.Path) -> None:
    assert 'Helpers for "quoted" things.' in (project / "docs/index.md").read_text()
    assert 'Helpers for \\"quoted\\" things.' in (project / SRC / "site.config.ts").read_text()


def test_chat_adds_privacy_disclosure_and_env_section(tmp_path: pathlib.Path) -> None:
    args = [a for a in ARGS if a not in ("--with-chat", "no")]
    target = tmp_path / "chat"
    assert scaffold_website.main([str(target), *args, "--with-chat", "yes"]) == 0
    assert "OpenRouter" in (target / SRC / "lib/legal.ts").read_text()
    env = (target / "website/.env.example").read_text()
    assert "RESEND_API_KEY=" in env and "OPENROUTER_FREE_API_KEY=" in env
    assert "OPENROUTER_FREE_API_KEY" in (target / "DEPLOYMENT.md").read_text()
    assert validate_website.validate(target, template=False).failed == []


def test_no_chat_means_no_openrouter_mention_in_legal_or_deploy(project: pathlib.Path) -> None:
    assert "OpenRouter" not in (project / SRC / "lib/legal.ts").read_text()
    assert "OPENROUTER" not in (project / "DEPLOYMENT.md").read_text()


def test_logo_files_are_placeholders_with_the_project_initial(project: pathlib.Path) -> None:
    for rel in ("website/public/logo.svg", f"{SRC}/app/icon.svg"):
        text = (project / rel).read_text()
        assert "data-placeholder-logo" in text and ">D<" in text


@pytest.mark.parametrize(
    ("rel", "old", "new", "rule"),
    [
        (f"{SRC}/components/site/site-footer.tsx", '"/privacy-policy"', '"/privacy"', "footer-links"),
        (f"{SRC}/app/layout.tsx", "<SiteFooter />", "", "footer-mounted"),
        (f"{SRC}/app/info/page.tsx", "buildMetadata(", "ignoredMetadata(", "og-metadata-on-every-page"),
        (f"{SRC}/app/page.tsx", "buildMetadata(", "ignoredMetadata(", "og-metadata-on-every-page"),
        (f"{SRC}/app/docs/[version]/[slug]/page.tsx", "buildMetadata(", "ignoredMetadata(", "og-metadata-on-every-page"),
        (f"{SRC}/lib/seo.ts", "summary_large_image", "summary", "og-helper-complete"),
        (f"{SRC}/lib/seo.ts", "canonical", "canon", "og-helper-complete"),
        (f"{SRC}/lib/seo.ts", 'OG_IMAGE_PATH = "/og.png"', 'OG_IMAGE_PATH = "/opengraph-image"', "og-image-served"),
        (f"{SRC}/app/layout.tsx", "metadataBase", "metadataBaseX", "og-layout-defaults"),
        (f"{SRC}/app/robots.ts", "sitemap", "map", "robots-and-sitemap"),
        (f"{SRC}/app/not-found.tsx", "index: false", "index: true", "not-found-noindex"),
        (f"{SRC}/app/api/contact/route.ts", "parsed.data.website", "parsed.data.name", "contact-api-guards"),
        (f"{SRC}/app/api/contact/route.ts", "rateLimited(clientId(request))", "false", "contact-api-guards"),
        (f"{SRC}/components/site/contact-form.tsx", "tabIndex={-1}", "", "contact-form-accessible"),
        (f"{SRC}/components/site/contact-form.tsx", 'aria-live="polite"', "", "contact-form-accessible"),
        ("website/.env.example", "CONTACT_WEBHOOK_URL=\n", "CONTACT_WEBHOOK_URL=https://hooks.example/x\n", "contact-env-documented"),
        (f"{SRC}/components/site/legal-page.tsx", "legalReviewed", "reviewed", "legal-draft-notice"),
        (f"{SRC}/lib/legal.ts", "We may update these terms", "We are fully compliant with GDPR; we may update these terms", "legal-no-compliance-claims"),
        (f"{SRC}/site.config.ts", 'contactEmail: "hello@example.com"', 'contactEmail: ""', "contact-email-set"),
        (f"{SRC}/components/site/site-header.tsx", "SITE.logo.src", "SITE.name", "logo-wired"),
        ("website/package.json", "check:seo", "check:seo-off", "seo-gate-wired"),
        (".github/workflows/website.yml", "check:seo", "check", "seo-gate-wired"),
        ("DEPLOYMENT.md", "Adding your logo", "Logo", "deployment-md-complete"),
        ("DEPLOYMENT.md", "CONTACT_WEBHOOK_URL", "CONTACT_HOOK", "deployment-md-covers-env"),
        ("CHANGELOG.md", "## [Unreleased]", "## Next", "changelog-md"),
    ],
)
def test_rules_catch_regressions(project: pathlib.Path, rel: str, old: str, new: str, rule: str) -> None:
    report = broken(project, rel, old, new)
    assert any(line.startswith(rule) for line in report.failed), report.failed


def test_a_stale_public_robots_txt_is_flagged(project: pathlib.Path) -> None:
    (project / "website/public/robots.txt").write_text("User-agent: *\nAllow: /\n")
    report = validate_website.validate(project, template=False)
    assert any(line.startswith("robots-and-sitemap") for line in report.failed)


def test_template_passes_without_launch_warnings_being_failures() -> None:
    report = validate_website.validate(SKILL / "template", template=True)
    assert report.failed == []
