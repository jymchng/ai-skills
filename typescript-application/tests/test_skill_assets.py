"""Structural checks for the ``typescript-application`` skill and its three templates.

These tests prove the skill is internally consistent: what ``SKILL.md`` promises exists,
every template carries the files and settings the skill mandates, documented commands are
real scripts, workflows are pinned, and nothing machine-specific leaked into shipped files.
They do **not** install dependencies, build, or run a template — see the README's
"Development and validation" section for what was executed and what was not.

Run with::

    python3 -m unittest discover -s typescript-application/tests -v

Standard library only (PyYAML is used for YAML parsing when importable; its absence is
reported as a skip, never as a pass).
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path
from typing import Any, Iterable

SKILL_ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = SKILL_ROOT / "templates"
REFERENCES = SKILL_ROOT / "references"

TEMPLATE_NAMES = ("typescript-application", "typescript-mcp-server", "typescript-worker")

REQUIRED_REFERENCES = (
    "architecture.md",
    "typescript-standards.md",
    "backend-api.md",
    "persistence.md",
    "security.md",
    "oauth-pkce.md",
    "async-concurrency.md",
    "frontend.md",
    "testing.md",
    "performance.md",
    "tooling-dependencies.md",
    "build-release-ci.md",
    "monorepo.md",
    "documentation-ai.md",
    "mcp-servers.md",
    "deploy-wasmer.md",
    "deploy-cloudflare-workers.md",
)

# Files every template must ship (alternatives are separated by "|").
REQUIRED_TEMPLATE_FILES = (
    "package.json",
    "pnpm-lock.yaml",
    "tsconfig.json",
    ".node-version",
    ".gitignore",
    "eslint.config.js|eslint.config.mjs|eslint.config.ts",
    "vitest.config.ts",
    ".prettierrc|.prettierrc.json|prettier.config.js|prettier.config.mjs",
    "README.md",
    "AGENTS.md",
    "CLAUDE.md",
)

# Scripts every template must define. `build` is not required of the worker, whose
# deployment build is Wrangler's own bundling.
REQUIRED_SCRIPTS = ("format:check", "lint", "typecheck", "test", "test:coverage")
BUILD_REQUIRED = ("typescript-application", "typescript-mcp-server")

STRICT_FLAGS = (
    "strict",
    "noUncheckedIndexedAccess",
    "exactOptionalPropertyTypes",
    "noImplicitOverride",
    "noFallthroughCasesInSwitch",
)

COVERAGE_FLOOR = 81
COVERAGE_METRICS = ("lines", "functions", "branches", "statements")

# pnpm sub-commands that are not project scripts. Anything else after `pnpm ` in a
# document must be a script in that template's package.json.
PNPM_BUILTINS = {
    "install", "i", "add", "remove", "rm", "update", "up", "audit", "outdated", "why",
    "list", "ls", "store", "approve-builds", "rebuild", "prune", "fetch", "import",
    "pack", "publish", "version", "config", "run", "exec", "dlx", "create", "init",
    "licenses", "setup", "self-update", "deploy", "link", "unlink", "dedupe", "doctor",
    "env", "root", "bin", "patch", "patch-commit", "cache", "test", "start", "stop",
    "restart", "help",
}

FORBIDDEN_ARTEFACTS = ("node_modules", "dist", "coverage", ".wrangler", "__pycache__", ".turbo")

TEXT_SUFFIXES = {
    ".md", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".jsonc", ".yml", ".yaml",
    ".toml", ".sql", ".sh", ".txt", ".css", ".html", ".py", "",
}

# Stored split so this file does not contain the strings it forbids.
LEAK_FRAGMENTS = (
    ("bnbchad", "90"),
    ("/ro", "ot/"),
    ("gmail", ".com"),
    (".claude/", "jobs"),
    ("9ca265", "df"),
    ("/tmp/", "claude"),
)


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _strip_jsonc(text: str) -> str:
    """Remove // and /* */ comments and trailing commas, respecting string literals."""
    out: list[str] = []
    i, n = 0, len(text)
    in_string = False
    while i < n:
        ch = text[i]
        if in_string:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if ch == '"':
                in_string = False
            i += 1
            continue
        if ch == '"':
            in_string = True
            out.append(ch)
            i += 1
        elif text.startswith("//", i):
            while i < n and text[i] != "\n":
                i += 1
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            i = n if end == -1 else end + 2
        else:
            out.append(ch)
            i += 1
    return re.sub(r",(\s*[}\]])", r"\1", "".join(out))


def _json(path: Path) -> Any:
    return json.loads(_strip_jsonc(_read(path)))


def _templates() -> Iterable[Path]:
    for name in TEMPLATE_NAMES:
        yield TEMPLATES / name


def _files(root: Path) -> Iterable[Path]:
    for path in sorted(root.rglob("*")):
        if path.is_file():
            yield path


def _exists_any(root: Path, spec: str) -> bool:
    return any((root / alt).exists() for alt in spec.split("|"))


def _yaml_available() -> bool:
    try:
        import yaml  # noqa: F401
    except ImportError:
        return False
    return True


class SkillManifestTest(unittest.TestCase):
    """SKILL.md is what a runtime discovers; it must be well-formed and honest."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.text = _read(SKILL_ROOT / "SKILL.md")
        match = re.match(r"^---\n(.*?)\n---\n", cls.text, re.S)
        assert match, "SKILL.md has no frontmatter"
        cls.front = match.group(1)

    def test_name_matches_directory(self) -> None:
        match = re.search(r'^name:\s*"?([\w-]+)"?\s*$', self.front, re.M)
        self.assertIsNotNone(match, "frontmatter has no name")
        self.assertEqual(SKILL_ROOT.name, match.group(1))

    def test_description_is_discoverable(self) -> None:
        match = re.search(r'^description:\s*"(.*)"\s*$', self.front, re.M)
        self.assertIsNotNone(match, "frontmatter has no quoted description")
        description = match.group(1)
        self.assertLessEqual(len(description), 1024, f"description is {len(description)} chars")
        self.assertIn("Use when", description, "description must say when to use the skill")

    def test_skill_md_stays_loadable(self) -> None:
        self.assertLessEqual(len(self.text.splitlines()), 500)

    def test_every_reference_is_linked_and_every_link_resolves(self) -> None:
        on_disk = {p.name for p in REFERENCES.glob("*.md")}
        for name in sorted(on_disk):
            with self.subTest(reference=name):
                self.assertIn(f"references/{name}", self.text, f"{name} not linked from SKILL.md")
        for linked in sorted(set(re.findall(r"references/([\w.-]+\.md)", self.text))):
            with self.subTest(link=linked):
                self.assertIn(linked, on_disk, f"SKILL.md links missing references/{linked}")

    def test_required_references_exist_and_are_substantive(self) -> None:
        for name in REQUIRED_REFERENCES:
            path = REFERENCES / name
            with self.subTest(reference=name):
                self.assertTrue(path.exists(), f"missing references/{name}")
                self.assertGreater(len(_read(path)), 1500, f"references/{name} is too thin")

    def test_every_template_is_mentioned(self) -> None:
        for name in TEMPLATE_NAMES:
            with self.subTest(template=name):
                self.assertIn(f"templates/{name}/", self.text)
                self.assertTrue((TEMPLATES / name).is_dir())

    def test_skill_level_documents_exist(self) -> None:
        for name in ("README.md", "AGENTS.md", "CLAUDE.md"):
            with self.subTest(document=name):
                self.assertGreater(len(_read(SKILL_ROOT / name)), 400)


class TemplateStructureTest(unittest.TestCase):
    def test_required_files(self) -> None:
        for template in _templates():
            for spec in REQUIRED_TEMPLATE_FILES:
                with self.subTest(template=template.name, file=spec):
                    self.assertTrue(_exists_any(template, spec), f"{template.name} lacks {spec}")

    def test_no_build_or_runtime_artefacts_checked_in(self) -> None:
        for template in _templates():
            offenders = [
                str(p.relative_to(template))
                for p in template.rglob("*")
                if any(part in FORBIDDEN_ARTEFACTS for part in p.relative_to(template).parts)
            ]
            with self.subTest(template=template.name):
                self.assertEqual([], offenders[:10])
            envs = [p.name for p in template.rglob(".env") if p.is_file()]
            with self.subTest(template=template.name, check="dotenv"):
                self.assertEqual([], envs, "a real .env file is shipped")

    def test_node_version_file_is_a_version(self) -> None:
        for template in _templates():
            with self.subTest(template=template.name):
                value = _read(template / ".node-version").strip().lstrip("v")
                self.assertRegex(value, r"^\d+(\.\d+){0,2}$")

    def test_claude_md_imports_agents_md(self) -> None:
        for template in _templates():
            with self.subTest(template=template.name):
                self.assertIn("@AGENTS.md", _read(template / "CLAUDE.md"))
                self.assertGreater(len(_read(template / "AGENTS.md")), 600)

    def test_all_json_parses(self) -> None:
        for template in _templates():
            for path in _files(template):
                if path.suffix in {".json", ".jsonc"} or path.name == ".prettierrc":
                    with self.subTest(file=str(path.relative_to(SKILL_ROOT))):
                        try:
                            _json(path)
                        except json.JSONDecodeError as error:
                            self.fail(f"{path}: {error}")


class PackageContractTest(unittest.TestCase):
    def test_package_manager_runtime_and_module_type(self) -> None:
        for template in _templates():
            package = _json(template / "package.json")
            with self.subTest(template=template.name):
                self.assertRegex(package.get("packageManager", ""), r"^pnpm@\d+\.\d+\.\d+")
                self.assertIn("node", package.get("engines", {}))
                self.assertEqual("module", package.get("type"), "templates are ESM")

    def test_required_scripts(self) -> None:
        for template in _templates():
            scripts = _json(template / "package.json").get("scripts", {})
            needed = REQUIRED_SCRIPTS + (("build",) if template.name in BUILD_REQUIRED else ())
            for script in needed:
                with self.subTest(template=template.name, script=script):
                    self.assertIn(script, scripts)

    def test_coverage_script_actually_enables_coverage(self) -> None:
        for template in _templates():
            scripts = _json(template / "package.json").get("scripts", {})
            with self.subTest(template=template.name):
                self.assertIn("coverage", scripts["test:coverage"])

    def test_documented_pnpm_commands_exist(self) -> None:
        pattern = re.compile(r"pnpm (?:run )?([a-z][a-z0-9:_-]*)")
        for template in _templates():
            scripts = set(_json(template / "package.json").get("scripts", {}))
            docs = [p for p in _files(template) if p.suffix == ".md"]
            for doc in docs:
                raw = _read(doc)
                # Only commands someone would type: fenced blocks and inline code spans.
                # Prose such as "a pnpm major" is not a command.
                code = re.findall(r"```.*?```", raw, flags=re.S)
                code += re.findall(r"`[^`\n]+`", re.sub(r"```.*?```", "", raw, flags=re.S))
                text = "\n".join(code)
                unknown = sorted(
                    {c for c in pattern.findall(text) if c not in scripts and c not in PNPM_BUILTINS}
                )
                with self.subTest(document=str(doc.relative_to(SKILL_ROOT))):
                    self.assertEqual([], unknown, f"documents scripts that do not exist: {unknown}")


class StrictnessTest(unittest.TestCase):
    def test_tsconfig_enables_strict_flags(self) -> None:
        for template in _templates():
            options = _json(template / "tsconfig.json").get("compilerOptions", {})
            for flag in STRICT_FLAGS:
                with self.subTest(template=template.name, flag=flag):
                    self.assertIs(options.get(flag), True, f"{flag} must be true")

    def test_coverage_thresholds(self) -> None:
        for template in _templates():
            config = _read(template / "vitest.config.ts")
            for metric in COVERAGE_METRICS:
                with self.subTest(template=template.name, metric=metric):
                    match = re.search(rf"\b{metric}\s*:\s*(\d+)", config)
                    self.assertIsNotNone(match, f"no {metric} threshold")
                    self.assertGreaterEqual(int(match.group(1)), COVERAGE_FLOOR)
            with self.subTest(template=template.name, setting="provider"):
                self.assertIn('"v8"', config.replace("'", '"'))

    def test_no_explicit_any_in_template_sources(self) -> None:
        pattern = re.compile(r"(:\s*any\b|\bas any\b|<any>)")
        for template in _templates():
            for path in _files(template / "src") if (template / "src").is_dir() else ():
                if path.suffix == ".ts":
                    with self.subTest(file=str(path.relative_to(SKILL_ROOT))):
                        self.assertIsNone(pattern.search(_read(path)), "explicit any")


class McpStdioSafetyTest(unittest.TestCase):
    def test_server_sources_never_log_to_stdout(self) -> None:
        src = TEMPLATES / "typescript-mcp-server" / "src"
        for path in _files(src):
            if path.suffix == ".ts":
                with self.subTest(file=str(path.relative_to(SKILL_ROOT))):
                    text = _read(path)
                    self.assertNotIn("console.log(", text)
                    self.assertNotIn("console.info(", text)


class ContainerTest(unittest.TestCase):
    def test_dockerfiles_are_multistage_nonroot_and_healthchecked(self) -> None:
        for template in _templates():
            dockerfile = template / "Dockerfile"
            if not dockerfile.exists():
                continue
            text = _read(dockerfile)
            with self.subTest(template=template.name):
                self.assertGreaterEqual(len(re.findall(r"^FROM ", text, re.M)), 2, "multi-stage")
                users = re.findall(r"^USER\s+(\S+)", text, re.M)
                self.assertTrue(users and users[-1] not in {"root", "0"}, "non-root USER")
                self.assertIn("HEALTHCHECK", text)

    def test_backend_and_mcp_ship_a_dockerfile(self) -> None:
        for name in BUILD_REQUIRED:
            with self.subTest(template=name):
                self.assertTrue((TEMPLATES / name / "Dockerfile").exists())


class WorkflowSecurityTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.workflows = {
            path: _read(path)
            for template in _templates()
            for path in sorted((template / ".github" / "workflows").glob("*.y*ml"))
        }

    def test_each_template_has_ci(self) -> None:
        for template in _templates():
            with self.subTest(template=template.name):
                self.assertTrue(any((template / ".github/workflows").glob("ci.y*ml")))

    def test_every_action_is_sha_pinned(self) -> None:
        uses = re.compile(r"uses:\s*([^\s#]+)")
        for path, body in self.workflows.items():
            for ref in uses.findall(body):
                if ref.startswith("./"):
                    continue
                with self.subTest(workflow=str(path.relative_to(SKILL_ROOT)), action=ref):
                    self.assertRegex(ref, r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$")

    def test_permissions_timeouts_and_concurrency_declared(self) -> None:
        for path, body in self.workflows.items():
            with self.subTest(workflow=str(path.relative_to(SKILL_ROOT))):
                self.assertIn("permissions:", body)
                self.assertNotIn("write-all", body)
                self.assertIn("timeout-minutes:", body)
                self.assertIn("concurrency:", body)

    def test_workflows_use_frozen_installs_and_do_not_deploy_from_pull_requests(self) -> None:
        for path, body in self.workflows.items():
            with self.subTest(workflow=str(path.relative_to(SKILL_ROOT))):
                if "pnpm install" in body:
                    self.assertIn("--frozen-lockfile", body)
                self.assertNotIn("pull_request_target", body)

    def test_yaml_parses(self) -> None:
        if not _yaml_available():
            self.skipTest("PyYAML not installed; YAML syntax unchecked")
        import yaml

        for template in _templates():
            for path in _files(template):
                if path.suffix in {".yml", ".yaml"}:
                    with self.subTest(file=str(path.relative_to(SKILL_ROOT))):
                        yaml.safe_load(_read(path))


class LeakageTest(unittest.TestCase):
    def test_no_machine_specific_strings_ship(self) -> None:
        needles = ["".join(parts) for parts in LEAK_FRAGMENTS]
        for path in _files(SKILL_ROOT):
            if "tests" in path.relative_to(SKILL_ROOT).parts[:1] or path.suffix not in TEXT_SUFFIXES:
                continue
            if path.name == "pnpm-lock.yaml":
                continue
            try:
                text = _read(path)
            except UnicodeDecodeError:
                continue
            for needle in needles:
                with self.subTest(file=str(path.relative_to(SKILL_ROOT)), needle=len(needle)):
                    self.assertNotIn(needle, text, "machine- or account-specific string shipped")


class ReadmeHonestyTest(unittest.TestCase):
    def test_readme_states_what_was_and_was_not_validated(self) -> None:
        text = _read(SKILL_ROOT / "README.md")
        self.assertIn("Development and validation", text)
        self.assertRegex(text, r"(?i)not executed|not run|could not")
        for name in TEMPLATE_NAMES:
            with self.subTest(template=name):
                self.assertIn(name, text)


if __name__ == "__main__":
    unittest.main(verbosity=2)
