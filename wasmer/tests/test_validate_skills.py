#!/usr/bin/env python3
"""Proof that validate_skills.py can actually fail.

Builds throwaway skill trees in a temp directory, points the validator at each, and asserts
it rejects the thing under test. A validator that only ever returns 0 is worthless; this is
the test that keeps it honest.

    python3 test_validate_skills.py
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
VALIDATOR = os.path.join(HERE, "validate_skills.py")

GOOD_DESC = (
    'Use when testing the validator. Defers to `wasmer-edge-deploy` for the real thing.'
)

GOOD_REF = "# Reference\n\n" + ("Body text for the reference document. " * 12) + "\n"


def make_skill(root: str, directory: str = "wasmer-edge-deploy", **overrides) -> str:
    """Create a minimal skill tree. `name=` overrides the frontmatter name only."""
    name = overrides.pop("name", directory)
    skill_dir = os.path.join(root, directory)
    os.makedirs(os.path.join(skill_dir, "references"), exist_ok=True)
    frontmatter = {
        "name": name,
        "description": GOOD_DESC,
        "license": "MIT",
        **overrides,
    }
    body = "\n".join(f"{k}: {v}" for k, v in frontmatter.items())
    text = f"---\n{body}\n---\n\n# Test\n\nSee [refs](references/one.md).\n"
    with open(os.path.join(skill_dir, "SKILL.md"), "w", encoding="utf-8") as f:
        f.write(text)
    with open(os.path.join(skill_dir, "references", "one.md"), "w", encoding="utf-8") as f:
        f.write(GOOD_REF)
    return skill_dir


class ValidatorTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = tempfile.mkdtemp(prefix="wasmer-skills-test-")
        self.addCleanup(shutil.rmtree, self.root, True)
        # The suite validates a set, so a sibling skill must exist for the cross-reference.
        make_skill(self.root, "wasmer-edge-deploy")

    def run_validator(self) -> tuple[int, str]:
        proc = subprocess.run(
            [sys.executable, VALIDATOR, self.root],
            capture_output=True,
            text=True,
        )
        return proc.returncode, proc.stdout + proc.stderr

    def write(self, rel: str, text: str) -> None:
        path = os.path.join(self.root, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)

    def test_good_tree_passes(self) -> None:
        rc, out = self.run_validator()
        self.assertEqual(rc, 0, out)
        self.assertIn("OK 1 skills validated", out)

    def test_name_must_match_directory(self) -> None:
        make_skill(self.root, "wasmer-edge-other", name="wasmer-edge-mismatch")
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("does not match directory", out)

    def test_description_must_say_when(self) -> None:
        make_skill(self.root, "wasmer-edge-deploy", description="Deploys things.")
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("does not state when to use", out)

    def test_missing_reference_is_caught(self) -> None:
        os.remove(os.path.join(self.root, "wasmer-edge-deploy", "references", "one.md"))
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("links missing references/one.md", out)

    def test_orphaned_reference_is_caught(self) -> None:
        self.write("wasmer-edge-deploy/references/orphan.md", GOOD_REF)
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("never linked from SKILL.md", out)

    def test_placeholder_reference_is_caught(self) -> None:
        self.write("wasmer-edge-deploy/references/one.md", "TODO\n")
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("suspiciously small", out)

    def test_unknown_sibling_skill_is_caught(self) -> None:
        make_skill(
            self.root,
            "wasmer-edge-deploy",
            description='Use when testing. See `wasmer-edge-nonexistent`.',
        )
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("unknown skill wasmer-edge-nonexistent", out)

    def test_wrong_license_is_caught(self) -> None:
        make_skill(self.root, "wasmer-edge-deploy", license="Apache-2.0")
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("license must be MIT", out)

    def test_no_frontmatter_is_caught(self) -> None:
        self.write("wasmer-edge-deploy/SKILL.md", "# no frontmatter here\n")
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("no YAML frontmatter", out)

    def test_leaked_path_is_caught(self) -> None:
        self.write(
            "wasmer-edge-deploy/references/one.md",
            GOOD_REF + "\nRun this from /root/projects/app.\n",
        )
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("absolute home path", out)

    def test_leaked_account_is_caught(self) -> None:
        self.write(
            "wasmer-edge-deploy/references/one.md",
            GOOD_REF + "\nDeployed as bnbchad90/example.\n",
        )
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("account or namespace name", out)

    def test_leaked_credentials_are_caught(self) -> None:
        self.write(
            "wasmer-edge-deploy/references/one.md",
            GOOD_REF + "\nkey s3ak_0123456789abcdef0123\n",
        )
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("S3 access/secret key", out)

    def test_documented_placeholder_host_is_allowed(self) -> None:
        self.write(
            "wasmer-edge-deploy/references/one.md",
            GOOD_REF + "\nHost looks like `psql.<region>.wasmernet.com`.\n",
        )
        rc, out = self.run_validator()
        self.assertEqual(rc, 0, out)

    def test_live_tenant_host_is_caught(self) -> None:
        self.write(
            "wasmer-edge-deploy/references/one.md",
            GOOD_REF + "\nHost was psql.fr-roub1.abc123.wasmernet.com:20184.\n",
        )
        rc, out = self.run_validator()
        self.assertEqual(rc, 1)
        self.assertIn("live database hostname", out)

    def test_empty_root_fails_loudly(self) -> None:
        empty = tempfile.mkdtemp(prefix="wasmer-skills-empty-")
        self.addCleanup(shutil.rmtree, empty, True)
        proc = subprocess.run(
            [sys.executable, VALIDATOR, empty], capture_output=True, text=True
        )
        self.assertEqual(proc.returncode, 1)
        self.assertIn("no wasmer-edge-* skills found", proc.stdout + proc.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
