"""Check that the skill's entrypoint and linked references ship together."""

import re
import unittest
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]


class SkillPackageTest(unittest.TestCase):
    def test_discovery_metadata(self):
        skill = (ROOT / "SKILL.md").read_text(encoding="utf-8")
        header = re.match(r"\A---\n(.*?)\n---\n", skill, re.DOTALL)
        self.assertIsNotNone(header)
        metadata = dict(line.split(": ", 1) for line in header[1].splitlines())
        self.assertEqual(metadata["name"], ROOT.name)
        self.assertTrue(0 < len(metadata["description"]) <= 1024)

    def test_document_links_stay_inside_the_skill(self):
        for source in ROOT.rglob("*.md"):
            content = source.read_text(encoding="utf-8")
            self.assertTrue(content.strip(), source)
            for link in re.findall(r"\]\(([^)]+)\)", content):
                target = urlsplit(link)
                if target.scheme or not target.path:
                    continue
                with self.subTest(source=source.name, link=link):
                    path = (source.parent / unquote(target.path)).resolve()
                    self.assertTrue(path.is_relative_to(ROOT))
                    self.assertTrue(path.is_file())

    def test_all_references_are_discoverable_from_the_entrypoint(self):
        skill = (ROOT / "SKILL.md").read_text(encoding="utf-8")
        linked = set(re.findall(r"\]\((references/[^)]+)\)", skill))
        shipped = {
            path.relative_to(ROOT).as_posix()
            for path in (ROOT / "references").glob("*.md")
        }
        self.assertTrue(shipped)
        self.assertEqual(linked, shipped)
