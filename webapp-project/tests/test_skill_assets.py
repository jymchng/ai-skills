"""Structural checks for the ``webapp-project`` skill and its template.

These tests are deliberately *structural*, not behavioural: they prove the skill
ships a coherent, internally consistent set of files and refuses to claim things
the template cannot back up. They do not install dependencies, build Next.js or
run Playwright — see ``docs/VALIDATION-RESULTS.md`` for what was and was not
executed.

Run with::

    python3 -m unittest discover -s webapp-project/tests -v

Standard library only, so the checks work in any CI image that has Python 3.8+.
PyYAML is used when importable for real YAML parsing and a strict structural
fallback is used when it is not; the fallback failing is never reported as a
pass.
"""

from __future__ import annotations

import json
import re
import stat
import sys
import unittest
import warnings
from pathlib import Path
from typing import Any, Iterable

SKILL_ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = SKILL_ROOT / "template"

REQUIRED_FILES = (
    "package.json",
    "pnpm-workspace.yaml",
    "tsconfig.json",
    "next.config.ts",
    "postcss.config.mjs",
    "tailwind.config.ts",
    "eslint.config.mjs",
    "prettier.config.mjs",
    ".prettierignore",
    ".gitignore",
    ".npmrc",
    ".env.example",
    "components.json",
    "drizzle.config.ts",
    "vitest.config.ts",
    "playwright.config.ts",
    "commitlint.config.ts",
    ".lintstagedrc.json",
    ".husky/pre-commit",
    ".husky/commit-msg",
    ".husky/pre-push",
    "docker-compose.yml",
    "knip.json",
    "renovate.json",
    "README.md",
    "CONTRIBUTING.md",
    "LICENSE",
    ".github/workflows/ci.yml",
    ".github/workflows/deploy.yml",
    ".github/workflows/dependency-review.yml",
    "src/app/layout.tsx",
    "src/app/page.tsx",
    "src/lib/env.ts",
    "src/lib/utils.ts",
    "src/lib/query-keys.ts",
    "src/server/auth/providers.ts",
    "src/server/auth/authorisation.ts",
    "src/server/auth/permissions.ts",
    "src/server/billing/webhook.ts",
    "src/app/api/stripe/webhook/route.ts",
    "src/db/schema/index.ts",
    "src/db/migrations/0000_init.sql",
)

# Every script must resolve to an installed binary or a checked-in config file.
# This is what stops the documentation from promising a command that cannot run.
TOOL_SCRIPTS = {
    "dev": "next",
    "build": "next",
    "start": "next",
    "preview": "next",
    "lint": "eslint",
    "lint:fix": "eslint",
    "format": "prettier",
    "format:check": "prettier",
    "typecheck": "tsc",
    "test": "vitest",
    "test:watch": "vitest",
    "test:coverage": "vitest",
    "test:e2e": "playwright",
    "test:e2e:ui": "playwright",
    "db:generate": "drizzle-kit",
    "db:migrate": "drizzle-kit",
    "db:push": "drizzle-kit",
    "db:studio": "drizzle-kit",
    "db:seed": "tsx",
    "db:drop": "drizzle-kit",
    "analyze": "next",
    "storybook": "storybook",
    "build-storybook": "storybook",
    "knip": "knip",
    "prepare": "husky",
}

SCRIPT_BINARIES = {
    "next": "next",
    "eslint": "eslint",
    "prettier": "prettier",
    "tsc": "typescript",
    "vitest": "vitest",
    "playwright": "@playwright/test",
    "drizzle-kit": "drizzle-kit",
    "tsx": "tsx",
    "storybook": "storybook",
    "knip": "knip",
    "husky": "husky",
}

SERVER_ONLY_MARKERS = ("server-only",)


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _json(path: Path) -> Any:
    return json.loads(_read(path))


def _template_files(*suffixes: str) -> Iterable[Path]:
    for suffix in suffixes:
        yield from sorted(TEMPLATE.rglob(f"*{suffix}"))


def _yaml_available() -> bool:
    try:
        import yaml  # noqa: F401
    except ImportError:
        return False
    return True


class RequiredFilesTest(unittest.TestCase):
    """The inventory the skill promises in its README must actually exist."""

    def test_every_required_file_exists_and_is_not_empty(self) -> None:
        missing = [name for name in REQUIRED_FILES if not (TEMPLATE / name).exists()]
        self.assertEqual([], missing, f"missing template files: {missing}")

        empty = [
            name
            for name in REQUIRED_FILES
            if (TEMPLATE / name).is_file() and not _read(TEMPLATE / name).strip()
        ]
        self.assertEqual([], empty, f"empty template files: {empty}")

    def test_no_placeholder_only_files(self) -> None:
        """A file whose whole body is a TODO is a promise, not a deliverable."""
        offenders = []
        placeholder = re.compile(r"^(#|//|/\*|\*)?\s*(TODO|FIXME|TBD|coming soon)\s*$", re.I)
        for path in TEMPLATE.rglob("*"):
            if not path.is_file() or path.suffix not in {".ts", ".tsx", ".mjs", ".js", ".json", ".yml", ".yaml", ".md", ".sql", ".css"}:
                continue
            if "node_modules" in path.parts:
                continue
            lines = [line.strip() for line in _read(path).splitlines() if line.strip()]
            if len(lines) <= 2 and lines and all(placeholder.match(line) for line in lines):
                offenders.append(str(path.relative_to(TEMPLATE)))
        self.assertEqual([], offenders, f"placeholder-only files: {offenders}")


class JsonTest(unittest.TestCase):
    """Every JSON file must parse — a broken tsconfig fails the whole app."""

    def test_all_json_files_parse(self) -> None:
        files = [p for p in _template_files(".json") if "node_modules" not in p.parts]
        self.assertGreater(len(files), 0, "no JSON files found")
        for path in files:
            with self.subTest(path=str(path.relative_to(TEMPLATE))):
                _json(path)


class YamlTest(unittest.TestCase):
    """Workflow and compose YAML must parse, not merely look plausible."""

    def test_all_yaml_files_parse(self) -> None:
        files = [
            p
            for p in TEMPLATE.rglob("*")
            if p.suffix in {".yml", ".yaml"} and "node_modules" not in p.parts
        ]
        self.assertGreater(len(files), 0, "no YAML files found")

        if _yaml_available():
            import yaml

            for path in files:
                with self.subTest(path=str(path.relative_to(TEMPLATE))):
                    yaml.safe_load(_read(path))
            return

        # Fallback: structural sanity only. Tabs, and lines that are neither a
        # comment, a blank line, a sequence item, nor a `key:`/`key: value`.
        for path in files:
            with self.subTest(path=str(path.relative_to(TEMPLATE))):
                for number, line in enumerate(_read(path).splitlines(), start=1):
                    if not line.strip() or line.lstrip().startswith("#"):
                        continue
                    self.assertNotIn("\t", line, f"{path}:{number} contains a tab")
                    stripped = line.strip()
                    self.assertTrue(
                        stripped.startswith("-")
                        or re.match(r"^[A-Za-z0-9_.\"'/$*{}-]+:\s?", stripped)
                        or stripped in {"|", ">", "---", "..."},
                        f"{path}:{number} is not valid YAML structure: {stripped!r}",
                    )


class ScriptsTest(unittest.TestCase):
    """Scripts must reference real tools and real files."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _json(TEMPLATE / "package.json")
        cls.scripts: dict[str, str] = cls.package["scripts"]
        cls.declared = {
            *(cls.package.get("dependencies") or {}),
            *(cls.package.get("devDependencies") or {}),
        }

    def test_scripts_match_documented_contract(self) -> None:
        self.assertEqual(
            sorted(TOOL_SCRIPTS),
            sorted(set(self.scripts) - {"check", "check:fix", "deps:check", "deps:update", "clean"}),
            "package.json scripts drifted from the contract the docs and CI rely on",
        )

    def test_every_script_uses_an_installed_tool(self) -> None:
        for name, command in self.scripts.items():
            with self.subTest(script=name):
                if name in TOOL_SCRIPTS:
                    package = SCRIPT_BINARIES[TOOL_SCRIPTS[name]]
                else:
                    continue
                self.assertIn(
                    package,
                    self.declared,
                    f"script '{name}' runs '{TOOL_SCRIPTS[name]}' but '{package}' is not a dependency",
                )

    def test_composite_scripts_only_call_other_scripts(self) -> None:
        for name in ("check", "check:fix", "preview"):
            with self.subTest(script=name):
                command = self.scripts[name]
                for called in re.findall(r"pnpm (?:run )?([a-z:-]+)", command):
                    self.assertIn(called, self.scripts, f"'{name}' calls unknown script '{called}'")

    def test_typecheck_runs_tsc_no_emit(self) -> None:
        self.assertEqual("tsc --noEmit", self.scripts["typecheck"])

    def test_coverage_script_enables_coverage(self) -> None:
        self.assertIn("--coverage", self.scripts["test:coverage"])

    def test_package_manager_is_pinned(self) -> None:
        self.assertRegex(self.package["packageManager"], r"^pnpm@\d+\.\d+\.\d+$")
        self.assertIn("node", self.package["engines"])


class CoveragePolicyTest(unittest.TestCase):
    """A gate must exist and hold real floors; reporting without one is not."""

    # Floors sit below the measured baseline against a live `TEST_DATABASE_URL`
    # (statements/lines ~68%, branches ~94%, functions ~95%). The gap to 100%
    # is concentrated in thin, declarative wiring (the Better Auth bootstrap,
    # the Stripe SDK adapter, pass-through route handlers) that is a poor
    # return on test effort — see the comment beside the thresholds in
    # `vitest.config.ts`. Raise these as real behaviour gets covered.
    MINIMUM_THRESHOLDS = {"lines": 60, "statements": 60, "branches": 85, "functions": 85}

    @classmethod
    def setUpClass(cls) -> None:
        cls.config = _read(TEMPLATE / "vitest.config.ts")

    def test_thresholds_meet_the_measured_baseline(self) -> None:
        for metric, minimum in self.MINIMUM_THRESHOLDS.items():
            with self.subTest(metric=metric):
                match = re.search(rf"{metric}:\s*(\d+)", self.config)
                self.assertIsNotNone(match, f"no coverage threshold for {metric}")
                value = int(match.group(1))
                self.assertGreaterEqual(value, minimum, f"{metric} threshold {value} < {minimum}")

    def test_coverage_provider_is_v8(self) -> None:
        self.assertIn('provider: "v8"', self.config)

    def test_all_three_report_formats_are_configured(self) -> None:
        for reporter in ("text", "html", "lcov"):
            self.assertIn(f'"{reporter}"', self.config, f"missing {reporter} reporter")


class SecretsTest(unittest.TestCase):
    """Nothing secret may be exposed through the public bundle prefix."""

    PUBLIC_PREFIX = "NEXT_PUBLIC_"
    SECRETISH = re.compile(r"(SECRET|TOKEN|PASSWORD|PRIVATE|API_?KEY|CREDENTIAL)", re.I)

    def test_env_example_does_not_expose_secrets_publicly(self) -> None:
        offenders = []
        for line in _read(TEMPLATE / ".env.example").splitlines():
            stripped = line.strip()
            if not stripped.startswith(self.PUBLIC_PREFIX) or "=" not in stripped:
                continue
            name = stripped.split("=", 1)[0]
            if self.SECRETISH.search(name):
                offenders.append(name)
        self.assertEqual([], offenders, f"secret-shaped public variables: {offenders}")

    def test_env_schema_client_block_holds_no_secrets(self) -> None:
        env_source = _read(TEMPLATE / "src/lib/env.ts")
        client_block = env_source.split("client: {", 1)
        self.assertEqual(2, len(client_block), "env.ts has no client block")
        block = client_block[1].split("},", 1)[0]
        public_names = re.findall(r"(NEXT_PUBLIC_\w+):", block)
        self.assertGreater(len(public_names), 0)
        for name in public_names:
            self.assertIsNone(self.SECRETISH.search(name), f"{name} looks like a secret")

    def test_example_env_covers_the_schema(self) -> None:
        example = set(re.findall(r"^([A-Z0-9_]+)=", _read(TEMPLATE / ".env.example"), re.M))
        schema = set(re.findall(r"^[ \t]+([A-Z][A-Z0-9_]+):", _read(TEMPLATE / "src/lib/env.ts"), re.M))
        missing = sorted(schema - example)
        self.assertEqual([], missing, f"env schema variables absent from .env.example: {missing}")


class WorkflowSecurityTest(unittest.TestCase):
    """A workflow that trusts a floating tag is a supply-chain liability."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.workflows = {
            path.name: _read(path) for path in sorted((TEMPLATE / ".github/workflows").glob("*.yml"))
        }

    def test_workflows_exist(self) -> None:
        self.assertEqual(
            {"ci.yml", "deploy.yml", "dependency-review.yml"}, set(self.workflows)
        )

    def test_every_action_is_sha_pinned(self) -> None:
        uses = re.compile(r"uses:\s*([^\s#]+)")
        for name, body in self.workflows.items():
            for ref in uses.findall(body):
                if ref.startswith("./"):
                    continue
                with self.subTest(workflow=name, action=ref):
                    self.assertRegex(
                        ref,
                        r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$",
                        f"{name}: '{ref}' is not pinned to a 40-character SHA",
                    )

    def test_permissions_are_declared_and_least_privilege(self) -> None:
        for name, body in self.workflows.items():
            with self.subTest(workflow=name):
                self.assertIn("permissions:", body, f"{name} declares no permissions")
                self.assertNotIn("write-all", body, f"{name} uses write-all")

    def test_jobs_have_timeouts_and_concurrency(self) -> None:
        for name, body in self.workflows.items():
            with self.subTest(workflow=name):
                self.assertIn("timeout-minutes:", body, f"{name} has no job timeout")
                self.assertIn("concurrency:", body, f"{name} has no concurrency group")

    def test_ci_enforces_the_same_checks_as_local(self) -> None:
        ci = self.workflows["ci.yml"]
        for script in ("format:check", "lint", "typecheck", "test:coverage", "build", "knip"):
            with self.subTest(script=script):
                self.assertIn(f"pnpm {script}", ci, f"CI does not run {script}")


class ServerBoundaryTest(unittest.TestCase):
    """Server-only code must not be reachable from a client component."""

    # Deliberate facades: each is documented, in its own header, as safe to
    # import from a client component (pure data/logic, type-only schema
    # imports, no Drizzle or environment code). They live under `src/server`
    # for proximity to the server-side modules they mirror, not because they
    # are server-only, so they are exempt from the blanket rule below.
    CLIENT_SAFE_SERVER_FACADES = frozenset(
        {"src/server/auth/authorisation.ts", "src/server/auth/permissions.ts"}
    )

    def test_server_modules_import_server_only(self) -> None:
        server_files = [
            p
            for p in (TEMPLATE / "src/server").rglob("*.ts")
            if p.suffix == ".ts"
            and not p.name.endswith(".test.ts")
            and str(p.relative_to(TEMPLATE)) not in self.CLIENT_SAFE_SERVER_FACADES
        ]
        self.assertGreater(len(server_files), 0, "no server modules found")
        for path in server_files:
            with self.subTest(path=str(path.relative_to(TEMPLATE))):
                self.assertIn("server-only", _read(path), f"{path} does not import 'server-only'")

    def test_db_module_is_server_only(self) -> None:
        self.assertIn("server-only", _read(TEMPLATE / "src/db/index.ts"))

    def test_client_components_do_not_import_server_modules(self) -> None:
        import_pattern = re.compile(r"from\s+[\"'](@/(?:db|server)[^\"']*)[\"']")
        offenders = []
        for path in list(TEMPLATE.rglob("*.tsx")) + list(TEMPLATE.rglob("*.ts")):
            if "node_modules" in path.parts:
                continue
            source = _read(path)
            if not source.lstrip().startswith(("\"use client\"", "'use client'")):
                continue
            for target in import_pattern.findall(source):
                # Server Actions (`"use server"`) are Next.js's sanctioned RPC
                # boundary: calling one from a client component is the normal
                # way to invoke one, not a leak. `@/server/auth/client` is the
                # documented client-safe facade over Better Auth, marked with
                # its own `"use client"`. Resolve the target as either a file
                # or a directory's `index.ts`, matching Node's own resolution.
                relative = target.removeprefix("@/")
                candidates = (
                    TEMPLATE / "src" / f"{relative}.ts",
                    TEMPLATE / "src" / relative / "index.ts",
                )
                target_path = next((c for c in candidates if c.exists()), None)
                if target_path is not None:
                    target_source = _read(target_path)
                    if target_source.lstrip().startswith(
                        ('"use server"', "'use server'", '"use client"', "'use client'")
                    ):
                        continue
                offenders.append(f"{path.relative_to(TEMPLATE)} -> {target}")
        self.assertEqual([], offenders, f"client components importing server code: {offenders}")


class DocumentationTest(unittest.TestCase):
    """Documentation may only promise commands that exist."""

    def _documented_scripts(self, text: str) -> set[str]:
        return set(re.findall(r"pnpm (?:run )?([a-z][a-z0-9:-]+)", text))

    def test_readme_and_contributing_only_reference_real_scripts(self) -> None:
        scripts = set(_json(TEMPLATE / "package.json")["scripts"]) | {
            "install",
            "exec",
            "dlx",
            "version",
        }
        for doc in ("README.md", "CONTRIBUTING.md"):
            with self.subTest(document=doc):
                referenced = self._documented_scripts(_read(TEMPLATE / doc))
                unknown = sorted(referenced - scripts)
                self.assertEqual([], unknown, f"{doc} references unknown scripts: {unknown}")

    def test_skill_documents_exist_and_reference_references(self) -> None:
        for name in ("SKILL.md", "README.md"):
            path = SKILL_ROOT / name
            with self.subTest(document=name):
                self.assertTrue(path.exists(), f"{name} is missing")
                self.assertGreater(len(_read(path)), 1000, f"{name} is too thin to be actionable")

    def test_every_reference_file_is_linked_from_the_skill(self) -> None:
        skill = _read(SKILL_ROOT / "SKILL.md")
        for path in sorted((SKILL_ROOT / "references").glob("*.md")):
            with self.subTest(reference=path.name):
                self.assertIn(path.name, skill, f"references/{path.name} is not linked from SKILL.md")

    def test_final_report_sections_present(self) -> None:
        results = SKILL_ROOT / "docs" / "VALIDATION-RESULTS.md"
        if not results.exists():
            self.skipTest("VALIDATION-RESULTS.md not generated yet")
        body = _read(results)
        for heading in ("Executed", "Not executed", "Limitations"):
            self.assertIn(heading, body, f"validation results omit '{heading}'")


class PublicSiteTest(unittest.TestCase):
    """Footer, legal pages, contact form, OG metadata, logo and ops docs."""

    ROUTES = ("terms-of-service", "privacy-policy", "info", "contact")
    PUBLIC_PAGES = (
        "src/app/page.tsx",
        "src/app/(auth)/sign-in/page.tsx",
        "src/app/(auth)/sign-up/page.tsx",
        *(f"src/app/(marketing)/{route}/page.tsx" for route in ROUTES),
    )

    def test_four_route_files_exist(self) -> None:
        for route in self.ROUTES:
            with self.subTest(route=route):
                self.assertTrue(
                    (TEMPLATE / f"src/app/(marketing)/{route}/page.tsx").is_file(),
                    f"missing page for /{route}",
                )

    def test_footer_links_all_four_routes(self) -> None:
        footer = _read(TEMPLATE / "src/components/layout/site-footer.tsx")
        config = _read(TEMPLATE / "src/lib/site-config.ts")
        self.assertIn("FOOTER_LEGAL_LINKS", footer)
        for route in self.ROUTES:
            with self.subTest(route=route):
                self.assertIn(f'href: "/{route}"', config)

    def test_footer_mounted_on_public_pages_not_dashboard(self) -> None:
        for path in (
            "src/app/page.tsx",
            "src/app/(marketing)/layout.tsx",
            "src/app/(auth)/layout.tsx",
        ):
            with self.subTest(path=path):
                self.assertIn("SiteFooter", _read(TEMPLATE / path))
        for path in TEMPLATE.joinpath("src/app/(dashboard)").rglob("*.tsx"):
            self.assertNotIn("SiteFooter", _read(path), f"{path} must not mount the public footer")

    def test_public_pages_use_build_metadata(self) -> None:
        for path in self.PUBLIC_PAGES:
            with self.subTest(path=path):
                source = _read(TEMPLATE / path)
                self.assertIn("buildMetadata", source, f"{path} lacks buildMetadata")
                self.assertRegex(source, r"export (const metadata|async function generateMetadata)")

    def test_auth_and_dashboard_are_noindex(self) -> None:
        for path in ("src/app/(auth)/sign-in/page.tsx", "src/app/(auth)/sign-up/page.tsx"):
            self.assertIn("noIndex: true", _read(TEMPLATE / path))
        self.assertIn("index: false", _read(TEMPLATE / "src/app/(dashboard)/layout.tsx"))

    def test_seo_helper_emits_every_field(self) -> None:
        seo = _read(TEMPLATE / "src/lib/seo.ts")
        for needle in ("canonical", "openGraph", "siteName", "locale", "images", "twitter", "summary_large_image"):
            with self.subTest(field=needle):
                self.assertIn(needle, seo)

    def test_share_image_robots_and_sitemap_exist(self) -> None:
        for name in ("opengraph-image.tsx", "twitter-image.tsx", "robots.ts", "sitemap.ts"):
            with self.subTest(file=name):
                self.assertTrue((TEMPLATE / "src/app" / name).is_file(), f"missing src/app/{name}")
        self.assertIn("ImageResponse", _read(TEMPLATE / "src/lib/og-image.tsx"))

    def test_contact_action_has_honeypot_zod_and_rate_limit(self) -> None:
        action = _read(TEMPLATE / "src/server/actions/contact.ts")
        self.assertIn("website", action, "honeypot check missing")
        self.assertIn("contactSchema", action, "Zod validation missing")
        self.assertIn("contactLimiter", action, "rate limit missing")
        self.assertTrue(action.lstrip().startswith('"use server"'))
        schema = _read(TEMPLATE / "src/lib/schemas/contact.ts")
        self.assertIn("website", schema)
        self.assertIn("from \"zod\"", schema)
        self.assertIn("CONTACT_WEBHOOK_URL", action)

    def test_new_env_var_declared_everywhere(self) -> None:
        name = "CONTACT_WEBHOOK_URL"
        self.assertRegex(_read(TEMPLATE / ".env.example"), rf"(?m)^{name}=")
        env_source = _read(TEMPLATE / "src/lib/env.ts")
        self.assertRegex(env_source, rf"{name}:\s*z\.")
        self.assertIn(f"process.env.{name}", env_source)

    def test_logo_favicon_and_config_reference_exist(self) -> None:
        config = _read(TEMPLATE / "src/lib/site-config.ts")
        self.assertIn("logo:", config)
        match = re.search(r'src:\s*"(/[^"]+)"', config)
        self.assertIsNotNone(match, "site-config has no logo.src")
        self.assertTrue((TEMPLATE / "public" / match.group(1).lstrip("/")).is_file(), "logo file missing")
        self.assertTrue(
            any((TEMPLATE / "src/app" / f).is_file() for f in ("icon.svg", "icon.png", "favicon.ico")),
            "favicon missing",
        )
        self.assertIn("isPlaceholder", config)

    def test_placeholder_logo_warns_but_does_not_fail(self) -> None:
        config = _read(TEMPLATE / "src/lib/site-config.ts")
        if re.search(r"isPlaceholder:\s*true", config):
            message = (
                "WARNING: webapp-project template logo is still a PLACEHOLDER "
                "(siteConfig.logo.isPlaceholder = true). Replace it before launch: "
                "see template/DEPLOYMENT.md section 8."
            )
            warnings.warn(message, stacklevel=1)
            print(f"\n{message}", file=sys.stderr)

    def test_deployment_and_changelog_exist(self) -> None:
        for name in ("DEPLOYMENT.md", "CHANGELOG.md"):
            with self.subTest(file=name):
                self.assertTrue((TEMPLATE / name).is_file(), f"{name} missing")
        changelog = _read(TEMPLATE / "CHANGELOG.md")
        self.assertIn("## [Unreleased]", changelog)
        for heading in ("Added", "Changed", "Fixed", "Security"):
            self.assertIn(f"### {heading}", changelog)

    def test_deployment_documents_every_env_var_and_the_logo(self) -> None:
        deployment = _read(TEMPLATE / "DEPLOYMENT.md")
        names = re.findall(r"^([A-Z][A-Z0-9_]+)=", _read(TEMPLATE / ".env.example"), re.M)
        missing = [n for n in names if n not in deployment]
        self.assertEqual([], missing, f"DEPLOYMENT.md omits env vars: {missing}")
        self.assertIn("logo", deployment.lower())
        self.assertIn("isPlaceholder", deployment)

    def test_skill_documents_the_rules(self) -> None:
        skill = _read(SKILL_ROOT / "SKILL.md")
        for needle in ("/terms-of-service", "/privacy-policy", "/info", "/contact", "CHANGELOG.md", "DEPLOYMENT.md"):
            with self.subTest(needle=needle):
                self.assertIn(needle, skill)
        self.assertTrue((SKILL_ROOT / "references/legal-and-seo.md").is_file())
        description = re.search(r'^description: "(.*)"$', skill, re.M)
        self.assertIsNotNone(description)
        self.assertLess(len(description.group(1)), 1024)


class HooksTest(unittest.TestCase):
    """A hook that is not executable, or not wired, is a no-op."""

    def test_hooks_are_executable_scripts(self) -> None:
        for hook in ("pre-commit", "commit-msg", "pre-push"):
            path = TEMPLATE / ".husky" / hook
            with self.subTest(hook=hook):
                mode = path.stat().st_mode
                self.assertTrue(mode & stat.S_IXUSR, f"{hook} is not executable")
                self.assertTrue(_read(path).startswith("#!/usr/bin/env sh"))

    def test_pre_commit_runs_lint_staged(self) -> None:
        self.assertIn("lint-staged", _read(TEMPLATE / ".husky/pre-commit"))

    def test_commit_msg_runs_commitlint(self) -> None:
        self.assertIn("commitlint", _read(TEMPLATE / ".husky/commit-msg"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
